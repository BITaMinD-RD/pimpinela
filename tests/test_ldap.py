import unittest

from rosetta.errors import StoreError
from rosetta.ldap.directory import LdapDirectory
from rosetta.ldap.passwords import PasswordCheck

BASE = "dc=example,dc=test"
PERSON, GROUP = "inetOrgPerson", "groupOfNames"
FILTERS = {"(|(objectClass=inetOrgPerson)(objectClass=user))": {PERSON, "user"}, "(|(objectClass=groupOfNames)(objectClass=group))": {GROUP, "group"}}

# Un directorio inventado: Ana y Bruno en Soporte, que esta dentro de Admins; Carla desactivada; Dani sin grupo
RECORDS = [
    {"dn": "uid=ana,ou=people,dc=example,dc=test", "attributes": {
        "objectClass": [PERSON], "entryUUID": "u-ana", "uid": "ana.gil", "cn": "Ana Gil", "sn": "Gil",
        "mail": ["ana@example.test", "ana2@example.test"], "telephoneNumber": "600 000 001"}},
    {"dn": "uid=bruno,ou=people,dc=example,dc=test", "attributes": {"objectClass": [PERSON], "entryUUID": "u-bruno", "uid": "Bruno", "cn": "Bruno Sanz", "sn": "Sanz"}},
    {"dn": "CN=Carla Ruiz,OU=People,DC=example,DC=test", "attributes": {
        "objectClass": ["user"], "objectGUID": "g-carla", "sAMAccountName": "carla", "cn": "Carla Ruiz", "userAccountControl": 514}},
    {"dn": "uid=dani,ou=people,dc=example,dc=test", "attributes": {"objectClass": [PERSON], "uid": "dani", "cn": "Dani Lara", "userAccountControl": 512}},
    {"dn": "cn=Soporte,ou=groups,dc=example,dc=test", "attributes": {
        "objectClass": [GROUP], "entryUUID": "u-soporte", "cn": "Soporte",
        "member": ["uid=ana,ou=people,dc=example,dc=test", "UID=Bruno, OU=people, DC=example, DC=test", "uid=fuera,dc=other,dc=test"]}},
    {"dn": "cn=Admins,ou=groups,dc=example,dc=test", "attributes": {
        "objectClass": [GROUP], "entryUUID": "u-admins", "cn": "Admins",
        "member": "cn=Soporte,ou=groups,dc=example,dc=test"}},
]


class FakeReader:
    """Solo entiende los filtros del adaptador: una clase de objeto, sola o en un OR."""

    def __init__(self, records=RECORDS):
        self.records = records
        self.searches = []

    def search(self, base, filter, attributes):
        self.searches.append((base, filter, attributes))
        classes = FILTERS[filter]
        return [r for r in self.records if base in r["dn"].lower() and classes & set(r["attributes"]["objectClass"])]


def directory():
    return LdapDirectory(FakeReader())


class TranslationTest(unittest.TestCase):
    def entry(self, id):
        return directory().entries.get({"ids": [id]})["list"][0]

    def test_a_person_follows_the_attribute_table(self):
        self.assertEqual({
            "id": "u-ana", "roles": ["person", "user"], "userName": "ana.gil", "name": "Ana Gil", "familyName": "Gil",
            "email": [{"value": "ana@example.test"}, {"value": "ana2@example.test"}], "telephone": [{"value": "600 000 001"}],
        }, self.entry("u-ana"))

    def test_the_id_is_the_directory_one_or_else_the_dn(self):
        self.assertEqual("g-carla", self.entry("g-carla")["id"])
        self.assertEqual("uid=dani,ou=people,dc=example,dc=test", self.entry("uid=dani,ou=people,dc=example,dc=test")["id"])

    def test_active_is_only_written_when_the_account_is_disabled(self):
        self.assertIs(False, self.entry("g-carla")["active"])
        self.assertNotIn("active", self.entry("u-ana"))
        self.assertNotIn("active", self.entry("uid=dani,ou=people,dc=example,dc=test"))

    def test_a_group_is_an_organization_with_its_name(self):
        self.assertEqual({"id": "u-soporte", "roles": ["organization"], "name": "Soporte"}, self.entry("u-soporte"))

    def test_members_make_memberships_even_of_a_group_in_a_group(self):
        links = {(m["member"], m["memberOf"]): m["id"] for m in directory().memberships.get()["list"]}
        self.assertEqual({
            ("u-ana", "u-soporte"): "u-ana--u-soporte",
            ("u-bruno", "u-soporte"): "u-bruno--u-soporte",
            ("u-soporte", "u-admins"): "u-soporte--u-admins",
        }, links)

    def test_the_reader_is_asked_only_for_what_the_table_needs(self):
        reader = FakeReader()
        LdapDirectory(reader)
        base, _, attributes = reader.searches[0]
        self.assertEqual(BASE, base)
        self.assertEqual(["entryUUID", "objectGUID", "uid", "sAMAccountName", "cn", "sn", "mail", "telephoneNumber", "userAccountControl"], attributes)


class StoresTest(unittest.TestCase):
    def test_find_a_user_by_name_ignoring_case(self):
        self.assertEqual(["u-bruno"], directory().entries.query({"filter": {"userName": " BRUNO"}})["ids"])

    def test_active_filter(self):
        self.assertEqual(["g-carla"], directory().entries.query({"filter": {"active": False}})["ids"])
        working = {"operator": "AND", "conditions": [{"role": "user"}, {"active": True}]}
        self.assertEqual(["u-ana", "u-bruno", "uid=dani,ou=people,dc=example,dc=test"], sorted(directory().entries.query({"filter": working})["ids"]))

    def test_member_deep_gives_the_groups_through_the_hierarchy(self):
        ids = directory().memberships.query({"filter": {"memberDeep": "u-ana"}})["ids"]
        self.assertEqual(["u-ana--u-soporte", "u-soporte--u-admins"], sorted(ids))
        self.assertEqual(["u-ana--u-soporte", "u-bruno--u-soporte", "u-soporte--u-admins"], sorted(directory().memberships.query({"filter": {"memberOfDeep": "u-admins"}})["ids"]))

    def test_a_person_without_group_has_no_memberships(self):
        self.assertEqual([], directory().memberships.query({"filter": {"memberDeep": "uid=dani,ou=people,dc=example,dc=test"}})["ids"])

    def test_sort_by_name(self):
        answer = directory().entries.query({"filter": {"role": "person"}, "sort": [{"property": "name", "isAscending": False}]})
        self.assertEqual(["uid=dani,ou=people,dc=example,dc=test", "g-carla", "u-bruno", "u-ana"], answer["ids"])

    def test_it_does_not_read_again_until_refresh(self):
        reader = FakeReader([])
        found = LdapDirectory(reader)
        reader.records = RECORDS
        self.assertEqual([], found.entries.query()["ids"])
        found.refresh()
        self.assertEqual(6, len(found.entries.query()["ids"]))

    def test_it_only_reads(self):
        self.assertFalse(hasattr(directory().entries, "set"))
        with self.assertRaises(StoreError):
            directory().entries.query({"filter": {"nope": 1}})


class PasswordTest(unittest.TestCase):
    SECRET = "s3cret-pw-invented"

    def port(self, calls=None):
        found = directory()

        def bind(dn, password):
            if calls is not None:
                calls.append(dn)
            return dn == "uid=ana,ou=people,dc=example,dc=test" and password == self.SECRET

        return PasswordCheck(found.dn_of, bind)

    def test_right_and_wrong(self):
        port = self.port()
        self.assertTrue(port.check("u-ana", self.SECRET))
        self.assertFalse(port.check("u-ana", "other"))
        self.assertFalse(port.check("u-bruno", self.SECRET))

    def test_an_empty_password_never_reaches_bind(self):
        calls = []
        port = self.port(calls)
        for empty in ("", None):
            self.assertFalse(port.check("u-ana", empty))
        self.assertEqual([], calls)

    def test_an_unknown_user_is_false_without_bind(self):
        calls = []
        self.assertFalse(self.port(calls).check("nobody", self.SECRET))
        self.assertEqual([], calls)

    def test_the_password_is_not_kept(self):
        port = self.port()
        port.check("u-ana", self.SECRET)
        self.assertNotIn(self.SECRET, repr(port) + repr(vars(port)))


if __name__ == "__main__":
    unittest.main()
