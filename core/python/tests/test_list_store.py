import unittest

from pimpinela_core.errors import StoreError
from pimpinela_core.list_store import ListStore
from pimpinela_core.writable_list_store import WritableListStore

ENTRIES = [
    {"id": "ana", "roles": ["person"], "name": "Ana"},
    {"id": "acme", "roles": ["organization"], "name": "Cabin", "lat": 1, "lon": 2},
    {"id": "bea", "roles": ["person", "user"], "name": "Bea", "userName": "Bea.X ", "active": False},
]
# The few conditions these tests need: what a package keeps in its lists is not the business of the store
CONDITIONS = {"uid": lambda item, id: item.get("id") == id, "role": lambda item, role: role in (item.get("roles") or [])}
SORTS = ("name", "lat")


def entries():
    return WritableListStore(ENTRIES, CONDITIONS, SORTS)


class ListStoreTest(unittest.TestCase):
    def test_get_keeps_the_order_asked_and_reports_the_missing(self):
        answer = entries().get({"ids": ["bea", "zed", "ana"], "properties": ["name"]})
        self.assertEqual([{"id": "bea", "name": "Bea"}, {"id": "ana", "name": "Ana"}], answer["list"])
        self.assertEqual(["zed"], answer["notFound"])

    def test_get_does_not_hand_out_the_stored_objects(self):
        store = entries()
        store.get()["list"][0]["name"] = "changed"
        self.assertEqual("Ana", store.get()["list"][0]["name"])

    def test_query_filters_sorts_and_pages(self):
        answer = entries().query({"sort": [{"property": "name", "isAscending": False}], "limit": 2, "calculateTotal": True})
        self.assertEqual(["acme", "bea"], answer["ids"])
        self.assertEqual(3, answer["total"])

    def test_missing_values_go_last_in_both_directions(self):
        for ascending in (True, False):
            ids = entries().query({"sort": [{"property": "lat", "isAscending": ascending}]})["ids"]
            self.assertEqual("acme", ids[0])

    def test_not_operator(self):
        ids = entries().query({"filter": {"operator": "NOT", "conditions": [{"role": "person"}]}})["ids"]
        self.assertEqual(["acme"], ids)

    def test_errors_have_their_type(self):
        for args, kind in [({"filter": {"nope": 1}}, "unsupportedFilter"), ({"sort": [{"property": "x"}]}, "unsupportedSort"),
                           ({"anchor": "zed"}, "anchorNotFound"), ({"limit": -1}, "invalidArguments")]:
            with self.assertRaises(StoreError) as caught:
                entries().query(args)
            self.assertEqual(kind, caught.exception.type)

    def test_the_read_store_has_no_write_verbs(self):
        store = ListStore(ENTRIES, CONDITIONS, SORTS)
        self.assertFalse(hasattr(store, "set") or hasattr(store, "changes"))


class SetTest(unittest.TestCase):
    def test_create_keeps_a_client_id_and_makes_one_when_missing(self):
        store = entries()
        answer = store.set({"create": {"a": {"id": "zoe", "name": "Zoe"}, "b": {"name": "Cy"}}})
        self.assertEqual("zoe", answer["created"]["a"]["id"])
        made = answer["created"]["b"]["id"]
        self.assertEqual("Cy", store.get({"ids": [made]})["list"][0]["name"])
        self.assertNotEqual(answer["oldState"], answer["newState"])

    def test_create_with_a_taken_id_is_invalid_properties(self):
        answer = entries().set({"create": {"a": {"id": "ana"}}})
        self.assertEqual({"type": "invalidProperties", "properties": ["id"]}, answer["notCreated"]["a"])

    def test_the_check_hook_rejects_what_it_names(self):
        store = WritableListStore([], check=lambda item, before=None: [] if item.get("name") else ["name"])
        answer = store.set({"create": {"a": {"id": "x"}}})
        self.assertEqual(["name"], answer["notCreated"]["a"]["properties"])
        self.assertEqual([], store.get()["list"])

    def test_the_check_hook_sees_the_object_as_it_was_and_the_prepare_hook_gives_what_is_kept(self):
        def check(item, before):
            return ["created"] if before is not None and item.get("created") != before.get("created") else []

        def prepare(item, before):
            return {**item, "version": 1 if before is None else before["version"] + 1}

        store = WritableListStore([], check=check, prepare=prepare)
        store.set({"create": {"a": {"id": "x", "created": "today"}}})
        self.assertEqual(1, store.get({"ids": ["x"]})["list"][0]["version"])
        answer = store.set({"update": {"x": {"title": "T"}}})
        self.assertEqual({"x": None}, answer["updated"])
        self.assertEqual(2, store.get({"ids": ["x"]})["list"][0]["version"])
        answer = store.set({"update": {"x": {"created": "tomorrow"}}})
        self.assertEqual({"x": {"type": "invalidProperties", "properties": ["created"]}}, answer["notUpdated"])
        self.assertEqual("today", store.get({"ids": ["x"]})["list"][0]["created"])

    def test_update_is_a_patch_where_null_removes(self):
        store = entries()
        answer = store.set({"update": {"acme": {"lat": None, "name": "Cabin 2"}, "ana": {"address": {"city": "Hilltown"}}}})
        self.assertEqual({"acme": None, "ana": None}, answer["updated"])
        self.assertEqual({"id": "acme", "roles": ["organization"], "name": "Cabin 2", "lon": 2}, store.get({"ids": ["acme"]})["list"][0])
        store.set({"update": {"ana": {"address/city": "Vigo"}}})
        self.assertEqual({"city": "Vigo"}, store.get({"ids": ["ana"]})["list"][0]["address"])
        store.set({"update": {"ana": {"address/city": None}}})
        self.assertEqual({}, store.get({"ids": ["ana"]})["list"][0]["address"])

    def test_bad_patches_come_back_as_errors_and_change_nothing(self):
        store = entries()
        answer = store.set({"update": {"ana": {"a/b": 1}, "bea": {"name": "x", "name/y": 1}, "zed": {"name": "x"}}})
        self.assertEqual({"ana": "invalidPatch", "bea": "invalidPatch", "zed": "notFound"}, {k: v["type"] for k, v in answer["notUpdated"].items()})
        self.assertEqual("Bea", store.get({"ids": ["bea"]})["list"][0]["name"])

    def test_changing_the_id_is_invalid_properties(self):
        answer = entries().set({"update": {"ana": {"id": "other"}}})
        self.assertEqual(["id"], answer["notUpdated"]["ana"]["properties"])

    def test_update_and_destroy_of_the_same_id_destroys(self):
        store = entries()
        answer = store.set({"update": {"ana": {"name": "x"}}, "destroy": ["ana"]})
        self.assertEqual("willDestroy", answer["notUpdated"]["ana"]["type"])
        self.assertEqual(["ana"], answer["destroyed"])
        self.assertEqual(["ana"], store.get({"ids": ["ana"]})["notFound"])

    def test_if_in_state_mismatch_leaves_everything_untouched(self):
        store = entries()
        before = store.get()
        with self.assertRaises(StoreError) as caught:
            store.set({"ifInState": "nope", "create": {"a": {"name": "Z"}}, "destroy": ["ana"]})
        self.assertEqual("stateMismatch", caught.exception.type)
        self.assertEqual(before, store.get())
        answer = store.set({"ifInState": store.state, "destroy": ["ana"]})
        self.assertEqual(["ana"], answer["destroyed"])

    def test_a_failed_item_does_not_block_the_others(self):
        store = entries()
        answer = store.set({"create": {"a": {"id": "new"}}, "update": {"zed": {"name": "x"}, "ana": {"name": "Ana 2"}}, "destroy": ["zed", "bea"]})
        self.assertEqual(["zed"], list(answer["notUpdated"]))
        self.assertEqual(["zed"], list(answer["notDestroyed"]))
        self.assertEqual(["ana", "new"], [item["id"] for item in store.get({"ids": ["ana", "new", "bea"]})["list"]])
        self.assertEqual(["bea"], store.get({"ids": ["bea"]})["notFound"])

    def test_a_set_that_changes_nothing_keeps_the_state(self):
        store = entries()
        answer = store.set({"destroy": ["zed"]})
        self.assertEqual(answer["oldState"], answer["newState"])

    def test_it_does_not_keep_what_the_caller_passed(self):
        store = entries()
        given = {"name": "Zoe", "email": [{"value": "z@example.test"}]}
        store.set({"create": {"a": {"id": "zoe", **given}}})
        given["email"][0]["value"] = "changed"
        self.assertEqual("z@example.test", store.get({"ids": ["zoe"]})["list"][0]["email"][0]["value"])
        patch = {"name": "Zoe 2"}
        store.set({"update": {"zoe": patch}})
        self.assertEqual({"name": "Zoe 2"}, patch)


class ChangesTest(unittest.TestCase):
    def test_changes_after_several_sets(self):
        store = entries()
        start = store.state
        store.set({"create": {"a": {"id": "n1"}, "b": {"id": "n2"}}})
        store.set({"update": {"ana": {"name": "A"}, "n1": {"name": "N"}}})
        store.set({"destroy": ["n2", "bea"]})
        answer = store.changes({"sinceState": start})
        self.assertEqual((["n1"], ["ana"], ["bea"]), (answer["created"], answer["updated"], answer["destroyed"]))
        self.assertEqual((start, store.state, False), (answer["oldState"], answer["newState"], answer["hasMoreChanges"]))

    def test_from_the_current_state_there_is_nothing(self):
        store = entries()
        answer = store.changes({"sinceState": store.state})
        self.assertEqual(([], [], []), (answer["created"], answer["updated"], answer["destroyed"]))

    def test_max_changes_counts_ids_and_goes_on_from_new_state(self):
        store = entries()
        start = store.state
        store.set({"update": {"ana": {"name": "A"}, "bea": {"name": "B"}, "acme": {"name": "C"}}})
        store.set({"update": {"ana": {"name": "A2"}}})
        first = store.changes({"sinceState": start, "maxChanges": 2})
        self.assertEqual((["ana", "bea"], True), (first["updated"], first["hasMoreChanges"]))
        second = store.changes({"sinceState": first["newState"], "maxChanges": 2})
        self.assertEqual((["acme", "ana"], False), (second["updated"], second["hasMoreChanges"]))

    def test_bad_arguments(self):
        store = entries()
        for since, kind in [("other:0", "cannotCalculateChanges"), (store.state.split(":")[0] + ":9", "cannotCalculateChanges"), ("junk", "cannotCalculateChanges"), (None, "cannotCalculateChanges")]:
            with self.assertRaises(StoreError) as caught:
                store.changes({"sinceState": since})
            self.assertEqual(kind, caught.exception.type)
        for bad in (0, -1, 1.5):
            with self.assertRaises(StoreError) as caught:
                store.changes({"sinceState": store.state, "maxChanges": bad})
            self.assertEqual("invalidArguments", caught.exception.type)

    def test_a_store_that_is_not_the_same_one_cannot_follow_the_state(self):
        with self.assertRaises(StoreError):
            entries().changes({"sinceState": entries().state})


if __name__ == "__main__":
    unittest.main()
