import unittest

from rosetta.conditions import store_setup
from rosetta.errors import StoreError
from rosetta.list_store import ListStore

ENTRIES = [
    {"id": "ana", "roles": ["person"], "name": "Ana"},
    {"id": "club", "roles": ["organization"], "name": "Club", "lat": 1, "lon": 2},
    {"id": "bea", "roles": ["person", "user"], "name": "Bea", "userName": "Bea.X ", "active": False},
]
LINKS = [
    {"id": "m1", "member": "ana", "memberOf": "team", "roleName": "player"},
    {"id": "m2", "member": "team", "memberOf": "club"},
    {"id": "m3", "member": "club", "memberOf": "cup", "roleName": "plays"},
]


def entries():
    return ListStore(ENTRIES, *store_setup("entries"))


def memberships():
    return ListStore(LINKS, *store_setup("memberships", ["plays"]))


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
        self.assertEqual(["club", "bea"], answer["ids"])
        self.assertEqual(3, answer["total"])

    def test_missing_values_go_last_in_both_directions(self):
        for ascending in (True, False):
            ids = entries().query({"sort": [{"property": "lat", "isAscending": ascending}]})["ids"]
            self.assertEqual("club", ids[0])

    def test_user_name_and_active(self):
        self.assertEqual(["bea"], entries().query({"filter": {"userName": "bea.x"}})["ids"])
        self.assertEqual(["bea"], entries().query({"filter": {"active": False}})["ids"])

    def test_not_operator(self):
        ids = entries().query({"filter": {"operator": "NOT", "conditions": [{"role": "person"}]}})["ids"]
        self.assertEqual(["club"], ids)

    def test_errors_have_their_type(self):
        for args, kind in [({"filter": {"nope": 1}}, "unsupportedFilter"), ({"sort": [{"property": "x"}]}, "unsupportedSort"),
                           ({"anchor": "zed"}, "anchorNotFound"), ({"limit": -1}, "invalidArguments")]:
            with self.assertRaises(StoreError) as caught:
                entries().query(args)
            self.assertEqual(kind, caught.exception.type)

    def test_deep_conditions_skip_loose_memberships(self):
        self.assertEqual(["m1", "m2"], memberships().query({"filter": {"memberDeep": "ana"}})["ids"])
        self.assertEqual(["m1", "m2"], memberships().query({"filter": {"memberOfDeep": "club"}})["ids"])
        self.assertEqual([], memberships().query({"filter": {"memberOfDeep": "cup"}})["ids"])

    def test_the_store_has_no_write_verbs(self):
        self.assertFalse(hasattr(entries(), "set"))


if __name__ == "__main__":
    unittest.main()
