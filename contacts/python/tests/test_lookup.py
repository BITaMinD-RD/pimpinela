import unittest

from pimpinela_core.errors import StoreError

from pimpinela_contacts.ldap import escape
from pimpinela_contacts.ldap.directory import LdapDirectory
from pimpinela_contacts.ldap.lookup import LdapLookup, MAX_DEPTH
from tests.fake_ldap import EXTRA, FakeReader, RECORDS

DANI = "uid=dani,ou=people,dc=example,dc=test"
ANA_DN = "uid=ana,ou=people,dc=example,dc=test"


def lookup(records=RECORDS):
    reader = FakeReader(records)
    return LdapLookup(reader), reader


class EscapeTest(unittest.TestCase):
    def test_filter_special_characters(self):
        self.assertEqual(r"x\29\28uid=\2a", escape.filter_value("x)(uid=*"))
        self.assertEqual(r"a\5c\00b", escape.filter_value("a\\\0b"))
        self.assertEqual("plain", escape.filter_value("plain"))

    def test_dn_special_characters(self):
        self.assertEqual(r"a\,b\+c\\d", escape.dn_value("a,b+c\\d"))
        self.assertEqual(r"\ a\ ", escape.dn_value(" a "))
        self.assertEqual(r"\#a", escape.dn_value("#a"))
        self.assertEqual(r"\ ", escape.dn_value(" "))


class EntryLookupTest(unittest.TestCase):
    def ids(self, name):
        found, _ = lookup()
        return found.entries.query({"filter": {"userName": name}})["ids"]

    def test_by_user_name_ignoring_case_and_spaces(self):
        self.assertEqual(["u-bruno"], self.ids(" BRUNO"))
        self.assertEqual(["u-ana"], self.ids("Ana.Gil"))
        self.assertEqual(["g-carla"], self.ids("carla"))

    def test_unknown_and_empty_names_find_nobody(self):
        self.assertEqual([], self.ids("nobody"))
        self.assertEqual([], self.ids("   "))

    def test_a_hostile_name_is_only_text(self):
        found, reader = lookup()
        self.assertEqual([], found.entries.query({"filter": {"userName": "x)(uid=*"}})["ids"])
        self.assertNotIn("(uid=*)", reader.searches[-1][1])
        self.assertIn(r"x\29\28uid=\2a", reader.searches[-1][1])
        self.assertEqual([], self.ids("*"))
        self.assertEqual([], self.ids("ana*"))

    def test_it_searches_only_the_people_block(self):
        found, reader = lookup()
        found.entries.query({"filter": {"userName": "ana.gil"}})
        self.assertEqual(1, len(reader.searches))
        base, filter, _ = reader.searches[0]
        self.assertEqual("dc=example,dc=test", base)
        self.assertEqual("(&(|(objectClass=inetOrgPerson)(objectClass=user))(|(uid=ana.gil)(sAMAccountName=ana.gil)))", filter)

    def test_the_answer_is_the_same_as_the_snapshots(self):
        snapshot = LdapDirectory(FakeReader()).entries
        direct, _ = lookup()
        for name in ("ana.gil", "carla", "dani"):
            want = snapshot.query({"filter": {"userName": name}})
            self.assertEqual(want["ids"], direct.entries.query({"filter": {"userName": name}})["ids"])
        want = snapshot.get({"ids": ["u-ana", "g-carla", DANI, "u-soporte", "zed"]})
        got = direct.entries.get({"ids": ["u-ana", "g-carla", DANI, "u-soporte", "zed"]})
        self.assertEqual(want["list"], got["list"])
        self.assertEqual(want["notFound"], got["notFound"])

    def test_get_by_uuid_and_by_dn(self):
        found, _ = lookup()
        self.assertEqual("Ana Gil", found.entries.get({"ids": ["u-ana"]})["list"][0]["name"])
        self.assertEqual("dani", found.entries.get({"ids": [DANI]})["list"][0]["userName"])
        # a DN that has a uuid gives the entry with its usual id
        self.assertEqual(["u-ana"], [e["id"] for e in found.entries.get({"ids": [ANA_DN]})["list"]])

    def test_get_properties_and_not_found(self):
        found, _ = lookup()
        answer = found.entries.get({"ids": ["u-ana", "zed", "uid=x,dc=other,dc=test"], "properties": ["name"]})
        self.assertEqual([{"id": "u-ana", "name": "Ana Gil"}], answer["list"])
        self.assertEqual(["zed", "uid=x,dc=other,dc=test"], answer["notFound"])

    def test_a_hostile_id_is_only_text(self):
        found, _ = lookup()
        self.assertEqual(["x)(entryUUID=*"], found.entries.get({"ids": ["x)(entryUUID=*"]})["notFound"])

    def test_paging(self):
        found, _ = lookup()
        answer = found.entries.query({"filter": {"userName": "ana.gil"}, "position": 1, "calculateTotal": True})
        self.assertEqual({"position": 1, "ids": [], "total": 1}, {k: answer[k] for k in ("position", "ids", "total")})
        self.assertEqual("anchorNotFound", self.error(found.entries, {"filter": {"userName": "ana.gil"}, "anchor": "zed"}))
        self.assertEqual("invalidArguments", self.error(found.entries, {"filter": {"userName": "ana.gil"}, "limit": -1}))

    def error(self, store, args):
        with self.assertRaises(StoreError) as caught:
            store.query(args)
        return caught.exception.type

    def test_everything_else_is_unsupported(self):
        found, reader = lookup()
        for filter in (None, {}, {"role": "user"}, {"userName": "a", "active": True}, {"operator": "AND", "conditions": [{"userName": "a"}]},
                       {"operator": "NOT", "conditions": [{"userName": "a"}]}):
            self.assertEqual("unsupportedFilter", self.error(found.entries, {"filter": filter}), filter)
        self.assertEqual("unsupportedSort", self.error(found.entries, {"filter": {"userName": "a"}, "sort": [{"property": "name"}]}))
        self.assertEqual("invalidArguments", self.error(found.entries, {"filter": {"userName": 5}}))
        self.assertEqual([], reader.searches)

    def test_get_needs_ids(self):
        with self.assertRaises(StoreError) as caught:
            lookup()[0].entries.get()
        self.assertEqual("invalidArguments", caught.exception.type)


class MembershipLookupTest(unittest.TestCase):
    def query(self, name, id, records=RECORDS, **more):
        return lookup(records)[0].memberships.query({"filter": {name: id}, **more})

    def test_member_gives_only_the_groups_that_list_it(self):
        self.assertEqual(["u-ana--u-soporte"], self.query("member", "u-ana")["ids"])
        self.assertEqual(["u-soporte--u-admins"], self.query("member", "u-soporte")["ids"])
        self.assertEqual(["u-ana--u-soporte"], self.query("member", ANA_DN)["ids"])

    def test_member_deep_climbs_through_a_nested_group(self):
        self.assertEqual(["u-ana--u-soporte", "u-soporte--u-admins"], self.query("memberDeep", "u-ana")["ids"])

    def test_the_same_as_the_snapshot(self):
        snapshot = LdapDirectory(FakeReader()).memberships
        for id in ("u-ana", "u-bruno", "u-soporte", "u-admins", DANI, "zed"):
            want = sorted(snapshot.query({"filter": {"memberDeep": id}})["ids"])
            self.assertEqual(want, sorted(self.query("memberDeep", id)["ids"]), id)

    def test_nobody_in_a_group_and_unknown_ids(self):
        self.assertEqual([], self.query("memberDeep", DANI)["ids"])
        self.assertEqual([], self.query("memberDeep", "zed")["ids"])
        self.assertEqual([], self.query("member", "x)(member=*")["ids"])

    def test_a_cycle_ends(self):
        records = [*RECORDS, *EXTRA]
        self.assertEqual(["u-eva--u-ping", "u-ping--u-pong", "u-pong--u-ping"], self.query("memberDeep", "u-eva", records)["ids"])
        self.assertEqual(["u-ping--u-pong"], self.query("member", "u-ping", records)["ids"])

    def test_the_depth_is_capped(self):
        people = [{"dn": f"cn=g{n},ou=groups,dc=example,dc=test", "attributes": {
            "objectClass": ["groupOfNames"], "entryUUID": f"g{n}", "member": f"cn=g{n - 1},ou=groups,dc=example,dc=test"}} for n in range(1, MAX_DEPTH + 5)]
        first = {"dn": "cn=g0,ou=groups,dc=example,dc=test", "attributes": {"objectClass": ["groupOfNames"], "entryUUID": "g0"}}
        self.assertEqual(MAX_DEPTH, len(self.query("memberDeep", "g0", [first, *people])["ids"]))

    def test_get_gives_what_query_answered(self):
        found, _ = lookup()
        ids = found.memberships.query({"filter": {"memberDeep": "u-ana"}})["ids"]
        answer = found.memberships.get({"ids": [*ids, "u-bruno--u-soporte"]})
        self.assertEqual([{"id": "u-ana--u-soporte", "member": "u-ana", "memberOf": "u-soporte"},
                          {"id": "u-soporte--u-admins", "member": "u-soporte", "memberOf": "u-admins"}], answer["list"])
        self.assertEqual(["u-bruno--u-soporte"], answer["notFound"])

    def test_paging(self):
        answer = self.query("memberDeep", "u-ana", limit=1, calculateTotal=True)
        self.assertEqual((["u-ana--u-soporte"], 2), (answer["ids"], answer["total"]))

    def test_everything_else_is_unsupported(self):
        found, reader = lookup()
        for filter in (None, {"memberOf": "u-soporte"}, {"memberOfDeep": "u-admins"}, {"operator": "OR", "conditions": [{"member": "u-ana"}]}):
            with self.assertRaises(StoreError) as caught:
                found.memberships.query({"filter": filter})
            self.assertEqual("unsupportedFilter", caught.exception.type)
        with self.assertRaises(StoreError) as caught:
            found.memberships.query({"filter": {"member": "u-ana"}, "sort": [{"property": "member"}]})
        self.assertEqual("unsupportedSort", caught.exception.type)
        self.assertEqual([], reader.searches)

    def test_it_never_reads_the_whole_tree(self):
        found, reader = lookup()
        found.memberships.query({"filter": {"memberDeep": "u-ana"}})
        self.assertTrue(all("(&" in filter for _, filter, _ in reader.searches))
        # groups only ask for their id, not all their members
        self.assertTrue(all("member" not in attributes for _, filter, attributes in reader.searches if "member=" in filter))


if __name__ == "__main__":
    unittest.main()
