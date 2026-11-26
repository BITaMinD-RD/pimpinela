"""What the directory is like, as data: where it is searched, which class is a person and which a group, and which LDAP attribute is each field of the entry.

It is the only thing that changes from one directory to another (OpenLDAP, Active Directory...): pass your own with the keys that change.
In the attribute tables the order rules: if several attributes give the same field, the first one that comes with a value counts.
"""

DEFAULT_SCHEMA = {
    "base": "dc=example,dc=test",
    # The id of an entry: the first of these it has; with none, its DN
    "id_attributes": ["entryUUID", "objectGUID"],
    # The fields that are a list of `{value}`; the rest, a text
    "list_fields": ["email", "telephone"],
    # An account is disabled if that attribute has that bit (AD: userAccountControl, 2)
    "disabled": {"attribute": "userAccountControl", "mask": 2},
    "people": {
        "filter": "(|(objectClass=inetOrgPerson)(objectClass=user))",
        "roles": ["person", "user"],
        "attributes": {
            "uid": "userName",
            "sAMAccountName": "userName",
            "cn": "name",
            "sn": "familyName",
            "mail": "email",
            "telephoneNumber": "telephone",
        },
    },
    "groups": {
        "filter": "(|(objectClass=groupOfNames)(objectClass=group))",
        "roles": ["organization"],
        "attributes": {"cn": "name"},
        # The attribute with the DNs of its members
        "members": "member",
    },
}


def attributes_to_read(schema, kind):
    """What is asked of the directory for that type (`people` or `groups`), without repeats."""
    part = schema[kind]
    wanted = [*schema["id_attributes"], *part["attributes"], part.get("members"), schema["disabled"]["attribute"] if kind == "people" else None]
    return list(dict.fromkeys(name for name in wanted if name))
