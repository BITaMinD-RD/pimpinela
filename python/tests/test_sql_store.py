import os
import sqlite3
import tempfile
import unittest

from rosetta.conditions import store_setup
from rosetta.errors import StoreError
from rosetta.sql_store import SqlStore

HOSTILE = "x'; DROP TABLE things; --"


def open_store(connection, name="entries"):
    return SqlStore(connection, name, *store_setup(name))


class PersistenceTest(unittest.TestCase):
    def test_things_state_and_changes_survive_a_restart(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "rosetta.db")
            first = sqlite3.connect(path)
            store = open_store(first)
            start = store.state
            store.set({"create": {"a": {"id": "ana", "name": "Ana"}, "b": {"id": "bea", "name": "Bea"}}})
            middle = store.state
            store.set({"update": {"ana": {"name": "Ana 2"}}, "destroy": ["bea"]})
            state = store.state
            first.close()

            second = sqlite3.connect(path)
            again = open_store(second)
            self.assertEqual(state, again.state)
            self.assertEqual([{"id": "ana", "name": "Ana 2"}], again.get()["list"])
            answer = again.changes({"sinceState": start})
            self.assertEqual((["ana"], [], []), (answer["created"], answer["updated"], answer["destroyed"]))
            answer = again.changes({"sinceState": middle})
            self.assertEqual(([], ["ana"], ["bea"]), (answer["created"], answer["updated"], answer["destroyed"]))
            self.assertEqual(state, again.set({"ifInState": state})["newState"])
            second.close()

    def test_the_schema_version_is_recorded_once(self):
        connection = sqlite3.connect(":memory:")
        open_store(connection)
        open_store(connection, "memberships")
        self.assertEqual([("schema", "1")], connection.execute("SELECT key, value FROM meta").fetchall())

    def test_an_unknown_schema_version_is_refused(self):
        connection = sqlite3.connect(":memory:")
        open_store(connection)
        connection.execute("UPDATE meta SET value = '99'")
        with self.assertRaises(StoreError) as caught:
            open_store(connection)
        self.assertEqual("serverFail", caught.exception.type)


class SharedFileTest(unittest.TestCase):
    def setUp(self):
        self._folder = tempfile.TemporaryDirectory()
        self.addCleanup(self._folder.cleanup)
        self.path = os.path.join(self._folder.name, "rosetta.db")

    def connect(self):
        connection = sqlite3.connect(self.path)
        self.addCleanup(connection.close)
        return connection

    def test_each_store_sees_what_the_other_writes(self):
        one, other = open_store(self.connect()), open_store(self.connect())
        start = other.state
        one.set({"create": {"a": {"id": "ana"}}})
        self.assertEqual(["ana"], other.query()["ids"])
        self.assertEqual(one.state, other.state)
        self.assertEqual(["ana"], other.changes({"sinceState": start})["created"])
        other.set({"update": {"ana": {"name": "A"}}})
        self.assertEqual("A", one.get({"ids": ["ana"]})["list"][0]["name"])

    def test_a_stale_if_in_state_is_a_state_mismatch(self):
        one, other = open_store(self.connect()), open_store(self.connect())
        old = one.state
        other.set({"create": {"a": {"id": "ana"}}})
        with self.assertRaises(StoreError) as caught:
            one.set({"ifInState": old, "create": {"b": {"id": "bea"}}})
        self.assertEqual("stateMismatch", caught.exception.type)
        self.assertEqual(["ana"], one.query()["ids"])

    def test_two_kinds_on_one_file_do_not_mix(self):
        connection = self.connect()
        entries, links = open_store(connection), open_store(connection, "memberships")
        entries.set({"create": {"a": {"id": "same", "name": "Ana"}}})
        links.set({"create": {"a": {"id": "same", "member": "ana", "memberOf": "acme"}}})
        self.assertEqual("Ana", entries.get()["list"][0]["name"])
        self.assertEqual("acme", links.get()["list"][0]["memberOf"])
        self.assertNotEqual(entries.state.split(":")[0], links.state.split(":")[0])
        links.set({"destroy": ["same"]})
        self.assertEqual(["same"], entries.query()["ids"])
        self.assertEqual(["same"], entries.changes({"sinceState": entries.state.split(":")[0] + ":0"})["created"])


class AtomicTest(unittest.TestCase):
    def test_a_set_that_raises_midway_leaves_the_database_untouched(self):
        connection = sqlite3.connect(":memory:")

        def check(item):
            if item.get("boom"):
                raise RuntimeError("boom")
            return []

        store = SqlStore(connection, "entries", *store_setup("entries"), check=check)
        store.set({"create": {"a": {"id": "ana"}}})
        before, state = store.get(), store.state
        with self.assertRaises(RuntimeError):
            store.set({"create": {"a": {"id": "new"}, "b": {"id": "bad", "boom": True}}, "destroy": ["ana"]})
        self.assertEqual((before, state), (store.get(), store.state))
        self.assertFalse(connection.in_transaction)
        store.set({"create": {"a": {"id": "again"}}})
        self.assertEqual(["ana", "again"], store.query()["ids"])

    def test_a_failed_state_check_writes_nothing(self):
        store = open_store(sqlite3.connect(":memory:"))
        with self.assertRaises(StoreError):
            store.set({"ifInState": "nope", "create": {"a": {"id": "x"}}})
        self.assertEqual([], store.get()["list"])


class HostileTextTest(unittest.TestCase):
    def test_a_hostile_name_is_rejected(self):
        connection = sqlite3.connect(":memory:")
        for name in (HOSTILE, "", "a b", "entries;", "1entries", "a" * 65, "café", None):
            with self.assertRaises(ValueError):
                SqlStore(connection, name)

    def test_a_hostile_id_and_value_come_back_verbatim(self):
        store = open_store(sqlite3.connect(":memory:"))
        thing = {"id": HOSTILE, "name": "O'Brien \"; -- \\ %_", "note": "ñá ☃ \x00?"}
        store.set({"create": {"a": thing}})
        self.assertEqual([thing], store.get({"ids": [HOSTILE]})["list"])
        self.assertEqual([HOSTILE], store.changes({"sinceState": store.state.split(":")[0] + ":0"})["created"])
        store.set({"update": {HOSTILE: {"name": "'; --"}}})
        self.assertEqual("'; --", store.get()["list"][0]["name"])
        store.set({"destroy": [HOSTILE]})
        self.assertEqual([], store.get()["list"])


if __name__ == "__main__":
    unittest.main()
