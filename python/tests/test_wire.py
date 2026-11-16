import json
import unittest

from rosetta import wire
from rosetta.errors import StoreError
from rosetta.conditions import store_setup
from rosetta.writable_list_store import WritableListStore

CAP = "urn:example:test:rosetta"


def entries():
    found, sorts = store_setup("entries", [])
    return WritableListStore([{"id": "u1", "roles": ["user"], "userName": "ana"}], found, sorts)


class ReadOnly:
    def __init__(self, store):
        self.get, self.query = store.get, store.query


def ask(calls, stores=None, using=(CAP,), **options):
    return wire.handle({"using": list(using), "methodCalls": calls}, stores or {"entries": entries()}, {CAP}, **options)["methodResponses"]


class EnvelopeTest(unittest.TestCase):
    def test_several_calls_are_answered_in_order(self):
        answers = ask([["entries/get", {"ids": ["u1"]}, "a"], ["entries/query", {}, "b"]])
        self.assertEqual(["entries/get", "entries/query"], [a[0] for a in answers])
        self.assertEqual(["a", "b"], [a[2] for a in answers])
        self.assertEqual("ana", answers[0][1]["list"][0]["userName"])
        self.assertEqual(["u1"], answers[1][1]["ids"])

    def test_an_error_in_the_middle_does_not_stop_the_next_calls(self):
        answers = ask([["entries/query", {"filter": {"nonsense": 1}}, "a"], ["entries/get", {}, "b"]])
        self.assertEqual(["error", {"type": "unsupportedFilter"}, "a"], answers[0])
        self.assertEqual("entries/get", answers[1][0])

    def test_unknown_kind_verb_and_names_are_unknown_method(self):
        for name in ("things/get", "entries/explode", "entries", "entries/get/x", "/get"):
            self.assertEqual([["error", {"type": "unknownMethod"}, "a"]], ask([[name, {}, "a"]]), name)

    def test_a_verb_the_store_does_not_have_is_unknown_method(self):
        stores = {"entries": ReadOnly(entries())}
        self.assertEqual("entries/get", ask([["entries/get", {}, "a"]], stores)[0][0])
        self.assertEqual([["error", {"type": "unknownMethod"}, "a"]], ask([["entries/set", {}, "a"]], stores))

    def test_a_malformed_call_is_invalid_arguments_and_the_rest_go_on(self):
        answers = ask([["entries/get", [], "a"], ["entries/get"], 7, ["entries/get", {}, 3], ["entries/get", {}, "z"]])
        self.assertEqual([["error", {"type": "invalidArguments"}, "a"], ["error", {"type": "invalidArguments"}, ""],
                          ["error", {"type": "invalidArguments"}, ""], ["error", {"type": "invalidArguments"}, ""]], answers[:4])
        self.assertEqual("entries/get", answers[4][0])

    def test_no_calls_no_answers(self):
        self.assertEqual([], ask([]))

    def test_account_id_is_ignored_and_not_passed_on(self):
        seen = []

        class Spy:
            def get(self, args):
                seen.append(args)
                return {}
        ask([["spy/get", {"accountId": "x", "ids": ["u1"]}, "a"]], {"spy": Spy()})
        self.assertEqual([{"ids": ["u1"]}], seen)

    def test_the_answer_is_what_the_store_gives(self):
        answers = ask([["entries/set", {"create": {"k": {"userName": "bo", "roles": ["user"]}}}, "a"]])
        self.assertEqual({"id"}, set(answers[0][1]["created"]["k"]))
        json.dumps(answers)


class RequestErrorTest(unittest.TestCase):
    def failing(self, request):
        with self.assertRaises(wire.RequestError) as caught:
            wire.handle(request, {"entries": entries()}, {CAP})
        return caught.exception

    def test_what_is_not_a_request(self):
        for request in (None, [], "x", 3, {}, {"using": [CAP]}, {"methodCalls": []}, {"using": CAP, "methodCalls": []},
                        {"using": [], "methodCalls": []}, {"using": [3], "methodCalls": []}, {"using": [CAP], "methodCalls": {}}):
            self.assertEqual(wire.NOT_REQUEST, self.failing(request).type, request)

    def test_a_capability_that_is_not_accepted(self):
        error = self.failing({"using": [CAP, "urn:other"], "methodCalls": []})
        self.assertEqual(wire.UNKNOWN_CAPABILITY, error.type)
        self.assertEqual({"type": wire.UNKNOWN_CAPABILITY, "status": 400, "detail": "not accepted: urn:other"}, wire.problem_details(error))

    def test_the_capability_is_whatever_the_application_passes(self):
        wire.handle({"using": ["urn:mine"], "methodCalls": []}, {}, {"urn:mine"})

    def test_a_body_that_is_not_json(self):
        for body in ("{", b"\xff\xfe", ""):
            with self.assertRaises(wire.RequestError) as caught:
                wire.loads(body)
            self.assertEqual(wire.NOT_JSON, caught.exception.type)
        self.assertEqual({"a": 1}, wire.loads(b'{"a": 1}'))

    def test_problem_details_without_detail(self):
        self.assertEqual({"type": wire.NOT_JSON, "status": 400}, wire.problem_details(wire.RequestError(wire.NOT_JSON)))


class GuardTest(unittest.TestCase):
    def test_the_guard_can_veto_one_call(self):
        def guard(kind, verb, args):
            if verb == "set":
                raise StoreError("forbidden")
            return args
        answers = ask([["entries/set", {}, "a"], ["entries/get", {}, "b"]], guard=guard)
        self.assertEqual(["error", {"type": "forbidden"}, "a"], answers[0])
        self.assertEqual("entries/get", answers[1][0])

    def test_the_guard_can_change_the_arguments(self):
        answers = ask([["entries/get", {}, "a"]], guard=lambda kind, verb, args: {**args, "ids": ["nope"]})
        self.assertEqual(["nope"], answers[0][1]["notFound"])

    def test_the_guard_sees_kind_verb_and_args_without_account(self):
        seen = []
        ask([["entries/get", {"accountId": "x", "ids": []}, "a"]], guard=lambda *call: seen.append(call) or call[2])
        self.assertEqual([("entries", "get", {"ids": []})], seen)

    def test_the_guard_is_not_asked_about_unknown_methods(self):
        seen = []
        ask([["entries/explode", {}, "a"]], guard=lambda *call: seen.append(call) or call[2])
        self.assertEqual([], seen)

    def test_a_failure_that_is_not_a_store_error_is_not_hidden(self):
        def guard(kind, verb, args):
            raise ValueError("bug")
        with self.assertRaises(ValueError):
            ask([["entries/get", {}, "a"]], guard=guard)


class WireStoreTest(unittest.TestCase):
    def test_it_builds_one_call_requests_and_raises_store_errors(self):
        sent = []
        store = entries()

        def send(request):
            sent.append(request)
            return wire.handle(request, {"entries": store}, {CAP})
        client = wire.WireStore(send, "entries", CAP)
        self.assertEqual(["u1"], client.query()["ids"])
        self.assertEqual({"using": [CAP], "methodCalls": [["entries/query", {}, "0"]]}, sent[0])
        with self.assertRaises(StoreError) as caught:
            client.query({"filter": {"nonsense": 1}})
        self.assertEqual("unsupportedFilter", caught.exception.type)


if __name__ == "__main__":
    unittest.main()
