import unittest

from pimpinela_core.writable_list_store import WritableListStore

from pimpinela_contacts.conditions import store_setup

ENTRIES = [
    {"id": "ana", "roles": ["person"], "name": "Ana"},
    {"id": "bea", "roles": ["person", "user"], "name": "Bea", "userName": "Bea.X ", "active": False},
]
LINKS = [
    {"id": "m1", "member": "ana", "memberOf": "team", "roleName": "worker"},
    {"id": "m2", "member": "team", "memberOf": "acme"},
    {"id": "m3", "member": "acme", "memberOf": "consortium", "roleName": "attends"},
]


def entries():
    return WritableListStore(ENTRIES, *store_setup("entries"))


def memberships():
    return WritableListStore(LINKS, *store_setup("memberships", ["attends"]))


class ConditionsTest(unittest.TestCase):
    def test_user_name_and_active(self):
        self.assertEqual(["bea"], entries().query({"filter": {"userName": "bea.x"}})["ids"])
        self.assertEqual(["bea"], entries().query({"filter": {"active": False}})["ids"])

    def test_deep_conditions_skip_loose_memberships(self):
        self.assertEqual(["m1", "m2"], memberships().query({"filter": {"memberDeep": "ana"}})["ids"])
        self.assertEqual(["m1", "m2"], memberships().query({"filter": {"memberOfDeep": "acme"}})["ids"])
        self.assertEqual([], memberships().query({"filter": {"memberOfDeep": "consortium"}})["ids"])


if __name__ == "__main__":
    unittest.main()
