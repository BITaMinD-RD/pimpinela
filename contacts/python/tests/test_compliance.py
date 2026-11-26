import json
import sqlite3
import unittest

from rosetta import compliance
from rosetta.conditions import store_setup
from rosetta.sql_store import SqlStore
from rosetta.wire import WireStore, handle
from rosetta.writable_list_store import WritableListStore

READ_VERBS = {"get", "query"}
ALL_VERBS = {"get", "query", "set", "changes"}


def make_store(data):
    def make(items, conditions):
        found, sorts = store_setup(conditions, data["looseRoles"])
        return WritableListStore(items, found, sorts)
    return make


def make_sql_store(data):
    """A fresh in-memory database per case, with the case's things already in it (without a record: that is how it starts)."""
    def make(items, conditions):
        found, sorts = store_setup(conditions, data["looseRoles"])
        store = SqlStore(sqlite3.connect(":memory:"), "entries", found, sorts)
        with store._storage.atomic():
            store._storage.commit({item["id"]: item for item in items}, [], [])
        return store
    return make


class ReadOnly:
    """A store that only reads: neither `set` nor `changes`."""

    def __init__(self, store):
        self.get, self.query = store.get, store.query


class IgnoresClientIds:
    """One whose ids are set by its engine: it ignores the `id` an object brings in `create`."""

    def __init__(self, store):
        self._store = store
        self.get, self.query, self.changes = store.get, store.query, store.changes

    def set(self, args=None):
        args = dict(args or {})
        if args.get("create"):
            args["create"] = {name: {key: value for key, value in obj.items() if key != "id"} for name, obj in args["create"].items()}
        return self._store.set(args)


def wrapped(data, wrapper):
    make = make_store(data)
    return lambda items, conditions: wrapper(make(items, conditions))


CAPABILITY = "urn:example:test:rosetta"


def through_the_wire(data):
    """Store -> `handle` -> `WireStore`, with one JSON going and another coming back in between: only what fits in JSON crosses."""
    make = make_store(data)

    def build(items, conditions):
        stores = {"entries": make(items, conditions)}

        def send(request):
            return json.loads(json.dumps(handle(json.loads(json.dumps(request)), stores, {CAPABILITY})))
        return WireStore(send, "entries", CAPABILITY)
    return build


def summary(label, results):
    ran = [r for r in results if r["status"] != "skipped"]
    skipped = [r for r in results if r["status"] == "skipped"]
    failed = [f"{r['name']}: {r['error']}" for r in ran if r["status"] == "failed"]
    print(f"\ncompliance ({label}): {len(ran)} ran, {len(ran) - len(failed)} passed, {len(skipped)} skipped (of {len(results)})")
    return ran, skipped, failed


class ComplianceTest(unittest.TestCase):
    def test_every_case_passes_on_the_writing_store(self):
        data = compliance.load()
        results = compliance.run(data, make_store(data), features={"clientId"}, verbs=ALL_VERBS)
        ran, skipped, failed = summary("writing", results)
        self.assertEqual([], failed)
        self.assertEqual((95, 0), (len(ran), len(skipped)))

    def test_every_case_passes_on_the_sql_store(self):
        data = compliance.load()
        results = compliance.run(data, make_sql_store(data), features={"clientId"}, verbs=ALL_VERBS)
        ran, skipped, failed = summary("sql", results)
        self.assertEqual([], failed)
        self.assertEqual((95, 0), (len(ran), len(skipped)))

    def test_every_case_passes_through_the_wire(self):
        data = compliance.load()
        results = compliance.run(data, through_the_wire(data), features={"clientId"}, verbs=ALL_VERBS)
        ran, skipped, failed = summary("wire", results)
        self.assertEqual([], failed)
        self.assertEqual((95, 0), (len(ran), len(skipped)))

    def test_a_read_only_store_skips_the_cases_that_write(self):
        data = compliance.load()
        results = compliance.run(data, wrapped(data, ReadOnly), verbs=READ_VERBS)
        ran, skipped, failed = summary("read only", results)
        self.assertEqual([], failed)
        self.assertGreater(len(ran), 0)
        self.assertGreater(len(skipped), 0)
        self.assertEqual(len(results), len(ran) + len(skipped))

    def test_a_store_that_ignores_client_ids_skips_only_the_client_id_cases(self):
        data = compliance.load()
        results = compliance.run(data, wrapped(data, IgnoresClientIds), features=set(), verbs=ALL_VERBS)
        ran, skipped, failed = summary("ignores client ids", results)
        self.assertEqual([], failed)
        wanted = [c["name"] for c in data["cases"] if c.get("optional") == "clientId"]
        self.assertGreater(len(wanted), 0)
        self.assertEqual(sorted(wanted), sorted(r["name"] for r in skipped))

    def test_a_case_with_other_verbs_is_skipped_and_counted(self):
        data = {"cases": [
            {"name": "reads", "conditions": "entries", "items": [], "steps": [{"verb": "get", "args": {}, "expect": {"contains": {"list": []}}}]},
            {"name": "writes", "conditions": "entries", "items": [], "steps": [{"verb": "set", "args": {}, "expect": {"contains": {}}}]},
        ], "datasets": {}, "looseRoles": []}
        results = compliance.run(data, make_store(data), verbs=READ_VERBS)
        self.assertEqual(["passed", "skipped"], [r["status"] for r in results])

    def test_a_store_without_the_verb_fails_when_nothing_says_so(self):
        data = {"cases": [
            {"name": "writes", "conditions": "entries", "items": [], "steps": [{"verb": "set", "args": {}, "expect": {"contains": {}}}]},
        ], "datasets": {}, "looseRoles": []}
        self.assertEqual("failed", compliance.run(data, wrapped(data, ReadOnly))[0]["status"])


if __name__ == "__main__":
    unittest.main()
