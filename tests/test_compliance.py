import unittest

from rosetta import compliance
from rosetta.conditions import store_setup
from rosetta.list_store import ListStore

READ_VERBS = {"get", "query"}


def make_store(data):
    def make(items, conditions):
        found, sorts = store_setup(conditions, data["looseRoles"])
        return ListStore(items, found, sorts)
    return make


class ComplianceTest(unittest.TestCase):
    def test_every_read_case_passes(self):
        data = compliance.load()
        results = compliance.run(data, make_store(data), verbs=READ_VERBS)
        ran = [r for r in results if r["status"] != "skipped"]
        skipped = [r for r in results if r["status"] == "skipped"]
        failed = [f"{r['name']}: {r['error']}" for r in ran if r["status"] == "failed"]
        print(f"\ncompliance: {len(ran)} ran, {len(ran) - len(failed)} passed, {len(skipped)} skipped (of {len(results)})")
        self.assertGreater(len(ran), 0)
        self.assertEqual([], failed)
        self.assertEqual(len(results), len(ran) + len(skipped))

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
        self.assertEqual("failed", compliance.run(data, make_store(data))[0]["status"])


if __name__ == "__main__":
    unittest.main()
