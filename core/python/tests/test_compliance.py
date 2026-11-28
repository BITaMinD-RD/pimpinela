import unittest

from pimpinela_core import compliance
from pimpinela_core.writable_list_store import WritableListStore

READ_VERBS = {"get", "query"}


def make_store(data):
    return lambda items, conditions: WritableListStore(items)


class ReadOnly:
    """A store that only reads: neither `set` nor `changes`."""

    def __init__(self, store):
        self.get, self.query = store.get, store.query


def wrapped(data, wrapper):
    make = make_store(data)
    return lambda items, conditions: wrapper(make(items, conditions))


class ReaderTest(unittest.TestCase):
    def test_a_case_with_other_verbs_is_skipped_and_counted(self):
        data = {"cases": [
            {"name": "reads", "conditions": "things", "items": [], "steps": [{"verb": "get", "args": {}, "expect": {"contains": {"list": []}}}]},
            {"name": "writes", "conditions": "things", "items": [], "steps": [{"verb": "set", "args": {}, "expect": {"contains": {}}}]},
        ], "datasets": {}}
        results = compliance.run(data, make_store(data), verbs=READ_VERBS)
        self.assertEqual(["passed", "skipped"], [r["status"] for r in results])

    def test_a_store_without_the_verb_fails_when_nothing_says_so(self):
        data = {"cases": [
            {"name": "writes", "conditions": "things", "items": [], "steps": [{"verb": "set", "args": {}, "expect": {"contains": {}}}]},
        ], "datasets": {}}
        self.assertEqual("failed", compliance.run(data, wrapped(data, ReadOnly))[0]["status"])


if __name__ == "__main__":
    unittest.main()
