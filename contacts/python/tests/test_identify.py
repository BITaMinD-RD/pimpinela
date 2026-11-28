import unittest

from pimpinela_core.list_store import ListStore

from pimpinela_contacts.conditions import store_setup
from pimpinela_contacts.identify import INACTIVE, UNKNOWN_USER, WRONG_PASSWORD, groups_of, identify, user_named
from pimpinela_contacts.ldap.directory import LdapDirectory
from pimpinela_contacts.ldap.lookup import LdapLookup
from pimpinela_contacts.ldap.open_as import open_as
from pimpinela_contacts.ldap.passwords import PasswordCheck
from pimpinela_contacts.ldap.translate import normal_dn
from tests.fake_ldap import EXTRA, FakeReader, RECORDS

SECRET = "s3cret-pw-invented"
TEMPLATE = "uid={username},ou=people,dc=example,dc=test"
DN_PASSWORDS = {"uid=ana,ou=people,dc=example,dc=test": SECRET, "CN=Carla Ruiz,OU=People,DC=example,DC=test": SECRET,
                "uid=bruno,ou=people,dc=example,dc=test": SECRET, "uid=eva,ou=people,dc=example,dc=test": SECRET,
                "uid=fred,ou=people,dc=example,dc=test": SECRET}
DN_PASSWORDS = {normal_dn(dn): password for dn, password in DN_PASSWORDS.items()}
ALL = [*RECORDS, *EXTRA]


class FixedPasswords:
    """A fake password port, with its calls noted."""

    def __init__(self, known):
        self.known, self.calls = known, []

    def check(self, user_id, password):
        self.calls.append(user_id)
        return self.known.get(user_id) == password


class Directory:
    def __init__(self, entries, memberships, passwords):
        self.entries, self.memberships, self.passwords = entries, memberships, passwords


def list_directory():
    entries = [
        {"id": "ana", "roles": ["person", "user"], "userName": "Ana.Gil", "name": "Ana"},
        {"id": "carla", "roles": ["user"], "userName": "carla", "active": False},
        {"id": "twin1", "roles": ["user"], "userName": "twin"}, {"id": "twin2", "roles": ["user"], "userName": "TWIN"},
        {"id": "contact", "roles": ["person"], "userName": "contact"},
        {"id": "team", "roles": ["organization"]}, {"id": "all", "roles": ["organization"]},
    ]
    links = [{"id": "m1", "member": "ana", "memberOf": "team"}, {"id": "m2", "member": "team", "memberOf": "all"}]
    return Directory(ListStore(entries, *store_setup("entries")), ListStore(links, *store_setup("memberships")),
                     FixedPasswords({"ana": SECRET, "carla": SECRET, "twin1": SECRET, "twin2": SECRET, "contact": SECRET}))


def snapshot_directory():
    found = LdapDirectory(FakeReader(ALL))
    binds = []
    bind = lambda dn, password: binds.append(dn) or DN_PASSWORDS.get(dn) == password
    return Directory(found.entries, found.memberships, PasswordCheck(found.dn_of, bind))


class Connects:
    """The fake `connect`: it accepts those of `DN_PASSWORDS` and notes each attempt."""

    def __init__(self):
        self.calls = []

    def __call__(self, dn, password):
        self.calls.append(dn)
        return FakeReader(ALL) if DN_PASSWORDS.get(normal_dn(dn)) == password else None


def bound_directory(user_name, password, connect=None):
    return open_as(connect or Connects(), TEMPLATE, user_name, password)


class IdentifyContract:
    """What `identify` does with any directory; each class below supplies its own."""

    names = {}

    def sign_in(self, name, password):
        raise NotImplementedError

    def test_a_user_gets_in_with_the_groups_through_the_hierarchy(self):
        who = self.sign_in(self.names["ana"], SECRET)
        self.assertTrue(who.ok)
        self.assertIsNone(who.reason)
        self.assertEqual(self.names["ana"].lower(), who.user["userName"].lower())
        self.assertEqual(self.names["groups"], sorted(who.groups))

    def test_the_name_ignores_case_and_spaces(self):
        self.assertTrue(self.sign_in(" " + self.names["ana"].upper(), SECRET).ok)

    def test_unknown_user(self):
        who = self.sign_in("nobody", SECRET)
        self.assertEqual((None, (), UNKNOWN_USER), (who.user, who.groups, who.reason))
        self.assertFalse(who.ok)

    def test_inactive_user(self):
        self.assertEqual(INACTIVE, self.sign_in("carla", SECRET).reason)

    def test_wrong_password(self):
        self.assertEqual(WRONG_PASSWORD, self.sign_in(self.names["ana"], "other").reason)

    def test_a_hostile_name_is_an_unknown_user(self):
        self.assertEqual(UNKNOWN_USER, self.sign_in("x)(uid=*", SECRET).reason)


class ListDirectoryTest(IdentifyContract, unittest.TestCase):
    names = {"ana": "ana.gil", "groups": ["all", "team"]}

    def setUp(self):
        self.directory = list_directory()

    def sign_in(self, name, password):
        return identify(self.directory, name, password)

    def test_two_users_with_the_same_name_is_a_failure(self):
        self.assertEqual(UNKNOWN_USER, self.sign_in("twin", SECRET).reason)

    def test_an_entry_that_is_not_a_user_does_not_sign_in(self):
        self.assertEqual(UNKNOWN_USER, self.sign_in("contact", SECRET).reason)

    def test_a_user_without_groups(self):
        self.assertEqual((), self.sign_in("carla", SECRET).groups)  # inactive: no groups either
        self.directory.passwords.known["twin1"] = SECRET
        self.directory.entries = ListStore([{"id": "twin1", "roles": ["user"], "userName": "solo"}], *store_setup("entries"))
        who = self.sign_in("solo", SECRET)
        self.assertEqual(((), None), (who.groups, who.reason))

    def test_an_empty_password_or_name_never_reaches_the_ports(self):
        for name, password in (("ana.gil", ""), ("ana.gil", None), ("", SECRET), (None, SECRET)):
            self.assertFalse(self.sign_in(name, password).ok)
        self.assertEqual([], self.directory.passwords.calls)

    def test_the_password_is_checked_after_the_user_is_found_and_active(self):
        self.sign_in("nobody", SECRET)
        self.sign_in("carla", SECRET)
        self.assertEqual([], self.directory.passwords.calls)


class LookupWithoutSigningInTest(unittest.TestCase):
    """`user_named` and `groups_of`, the two halves of `identify` that do not ask for a password."""

    def setUp(self):
        self.directory = list_directory()

    def test_a_user_is_found_by_name_without_a_password(self):
        self.assertEqual("ana", user_named(self.directory.entries, " ANA.gil")["id"])

    def test_not_found_when_missing_ambiguous_or_not_a_user(self):
        for name in ("nobody", "twin", "contact"):
            self.assertIsNone(user_named(self.directory.entries, name))

    def test_the_groups_of_an_entry_go_up_the_hierarchy(self):
        self.assertEqual(["all", "team"], sorted(groups_of(self.directory.memberships, "ana")))
        self.assertEqual((), groups_of(self.directory.memberships, "carla"))


class SnapshotDirectoryTest(IdentifyContract, unittest.TestCase):
    names = {"ana": "ana.gil", "groups": ["u-admins", "u-soporte"]}

    def setUp(self):
        self.directory = snapshot_directory()

    def sign_in(self, name, password):
        return identify(self.directory, name, password)

    def test_a_cycle_does_not_hang(self):
        self.assertEqual(["u-ping", "u-pong"], sorted(self.sign_in("eva", SECRET).groups))

    def test_empty_password_does_not_bind(self):
        calls = []
        self.directory.passwords = PasswordCheck(lambda id: "dn", lambda dn, password: calls.append(dn))
        self.assertFalse(self.sign_in("ana.gil", "").ok)
        self.assertEqual([], calls)


class OpenAsTest(unittest.TestCase):
    def test_a_user_gets_in_with_the_groups_through_the_hierarchy(self):
        who = identify(bound_directory("bruno", SECRET), "bruno", SECRET)
        self.assertTrue(who.ok)
        self.assertEqual(["u-admins", "u-soporte"], sorted(who.groups))
        self.assertEqual(["u-ping", "u-pong"], sorted(identify(bound_directory("eva", SECRET), "eva", SECRET).groups))

    def test_a_hostile_name_does_not_bind(self):
        self.assertIsNone(bound_directory("x)(uid=*", SECRET))

    def test_a_refused_bind_gives_none(self):
        self.assertIsNone(bound_directory("bruno", "other"))
        self.assertIsNone(bound_directory("nobody", SECRET))

    def test_an_inactive_user_that_binds_is_still_inactive(self):
        directory = bound_directory("fred", SECRET)
        self.assertIsNotNone(directory)
        self.assertEqual(INACTIVE, identify(directory, "fred", SECRET).reason)

    def test_empty_password_or_name_never_reaches_connect(self):
        connect = Connects()
        for name, password in (("ana", ""), ("ana", None), ("", SECRET), ("  ", SECRET), (None, SECRET)):
            self.assertIsNone(bound_directory(name, password, connect))
        self.assertEqual([], connect.calls)

    def test_the_dn_is_built_with_the_name_escaped(self):
        connect = Connects()
        bound_directory("x,ou=admins+y", SECRET, connect)
        self.assertEqual([r"uid=x\,ou=admins\+y,ou=people,dc=example,dc=test"], connect.calls)

    def test_it_only_vouches_for_the_user_that_bound(self):
        directory = bound_directory("bruno", SECRET)
        self.assertTrue(directory.passwords.check("u-bruno", SECRET))
        self.assertTrue(directory.passwords.check("uid=bruno,ou=people,dc=example,dc=test", SECRET))
        self.assertFalse(directory.passwords.check("u-ana", SECRET))
        self.assertFalse(directory.passwords.check("zed", SECRET))
        self.assertFalse(directory.passwords.check("u-bruno", ""))

    def test_a_name_that_is_another_user_does_not_pass(self):
        # signs in as bruno and asks to be ana: ana's id is not the DN that was verified
        directory = bound_directory("bruno", SECRET)
        self.assertEqual(WRONG_PASSWORD, identify(directory, "ana.gil", SECRET).reason)

    def test_it_reads_with_direct_searches_only(self):
        reader = FakeReader(ALL)
        directory = open_as(lambda dn, password: reader, TEMPLATE, "bruno", SECRET)
        identify(directory, "bruno", SECRET)
        self.assertTrue(all("(&" in filter for _, filter, _ in reader.searches))


class NoPasswordKeptTest(unittest.TestCase):
    def test_the_result_does_not_hold_it(self):
        for directory, name in ((list_directory(), "ana.gil"), (snapshot_directory(), "ana.gil"), (bound_directory("bruno", SECRET), "bruno")):
            who = identify(directory, name, SECRET)
            self.assertTrue(who.ok)
            self.assertNotIn(SECRET, repr(who) + repr(vars(who)))

    def test_the_failures_do_not_hold_it_either(self):
        who = identify(list_directory(), "ana.gil", SECRET + "x")
        self.assertNotIn(SECRET, repr(who) + repr(vars(who)))

    def test_the_directory_objects_do_not_keep_it(self):
        directory = bound_directory("bruno", SECRET)
        identify(directory, "bruno", SECRET)
        seen = [directory, directory.entries, directory.memberships, directory.passwords]
        for thing in seen:
            self.assertNotIn(SECRET, repr(thing) + repr(vars(thing)))
        self.assertNotIn(SECRET, repr(vars(directory.passwords)))

    def test_the_result_is_frozen(self):
        with self.assertRaises(Exception):
            identify(list_directory(), "ana.gil", SECRET).user = None


if __name__ == "__main__":
    unittest.main()
