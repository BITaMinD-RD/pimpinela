"""An invented LDAP directory and a fake reader that really understands filters: equality, presence, `&` and `|`, with their escapes (RFC 4515).

What it does not understand (substrings with `*`) fails: that way an unescaped value shows."""
import re

from pimpinela_contacts.ldap.translate import normal_dn, values

BASE = "dc=example,dc=test"
PERSON, GROUP = "inetOrgPerson", "groupOfNames"

# An invented directory: Ana and Bruno in Soporte, which is inside Admins; Carla disabled; Dani without a group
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



# Two groups that contain each other and Eva in one (to test that a circle ends), and Fred, disabled and with the DN that `uid=` gives
EXTRA = [
    {"dn": "uid=eva,ou=people,dc=example,dc=test", "attributes": {"objectClass": [PERSON], "entryUUID": "u-eva", "uid": "eva", "cn": "Eva Mora"}},
    {"dn": "uid=fred,ou=people,dc=example,dc=test", "attributes": {"objectClass": [PERSON], "entryUUID": "u-fred", "uid": "fred", "cn": "Fred Pons", "userAccountControl": 514}},
    {"dn": "cn=Ping,ou=groups,dc=example,dc=test", "attributes": {
        "objectClass": [GROUP], "entryUUID": "u-ping", "cn": "Ping", "member": ["uid=eva,ou=people,dc=example,dc=test", "cn=Pong,ou=groups,dc=example,dc=test"]}},
    {"dn": "cn=Pong,ou=groups,dc=example,dc=test", "attributes": {"objectClass": [GROUP], "entryUUID": "u-pong", "cn": "Pong", "member": "cn=Ping,ou=groups,dc=example,dc=test"}},
]


def _parse(text, at=0):
    """`(node, where it continues)`: a node is `("&" | "|", [nodes])` or `("=", attribute, value with escapes undone)`."""
    assert text[at] == "(", f"bad filter {text!r}"
    if text[at + 1] in "&|":
        op, at, parts = text[at + 1], at + 2, []
        while text[at] == "(":
            part, at = _parse(text, at)
            parts.append(part)
        assert text[at] == ")", f"bad filter {text!r}"
        return (op, parts), at + 1
    end = text.index(")", at)
    name, _, raw = text[at + 1:end].partition("=")
    return ("=", name, raw), end + 1


def _unescape(raw):
    return re.sub(r"\\([0-9a-fA-F]{2})", lambda m: chr(int(m.group(1), 16)), raw)


def _matches(node, record):
    if node[0] == "&":
        return all(_matches(part, record) for part in node[1])
    if node[0] == "|":
        return any(_matches(part, record) for part in node[1])
    _, name, raw = node
    found = values(record, name)
    if raw == "*":
        return bool(found)
    assert "*" not in raw, f"substring filters are not understood: {raw!r}"
    # Like LDAP: ignoring case and, in a DN, without extra spaces
    return any(normal_dn(v) == normal_dn(_unescape(raw)) for v in found)


class FakeReader:
    def __init__(self, records=RECORDS):
        self.records = records
        self.searches = []

    def search(self, base, filter, attributes):
        self.searches.append((base, filter, attributes))
        node, end = _parse(filter)
        assert end == len(filter), f"bad filter {filter!r}"
        return [r for r in self.records if normal_dn(r["dn"]).endswith(normal_dn(base)) and _matches(node, r)]
