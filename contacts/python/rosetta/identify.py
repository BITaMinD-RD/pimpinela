"""Signing in: who this user is and which groups they are in, over any directory with `entries`, `memberships` and `passwords`.

The directory is what is given: two stores (`get` and `query`) and a port `passwords.check(user_id, password) -> bool`. They can be from an in-memory list, from LDAP or from anything else.
Nothing is logged here: if it fails, the result says why (`reason`) and whoever calls decides whether to note it. The password only crosses through `check`: it is not in the result.
What each group lets you do is not from here: it belongs to each application.
"""
from dataclasses import dataclass

from .entry import is_active

USER_ROLE = "user"

# Why it did not get in
UNKNOWN_USER = "unknownUser"
INACTIVE = "inactive"
WRONG_PASSWORD = "wrongPassword"


@dataclass(frozen=True)
class Identity:
    """`user` (the entry) and `groups` (ids of the groups, going up the hierarchy) if it got in; otherwise, `reason`."""

    user: dict = None
    groups: tuple = ()
    reason: str = None

    @property
    def ok(self):
        return self.reason is None


def user_named(entries, user_name):
    """The entry with role `user` of that name, or None if there is none or there is more than one. It is what `identify` uses, for whoever needs to find a user without signing in."""
    ids = entries.query({"filter": {"userName": user_name}})["ids"]
    found = entries.get({"ids": ids})["list"] if ids else []
    users = [entry for entry in found if USER_ROLE in entry.get("roles", [])]
    return users[0] if len(users) == 1 else None


def groups_of(memberships, user_id):
    """The ids of the groups of an entry, going up the hierarchy, without repeats."""
    ids = memberships.query({"filter": {"memberDeep": user_id}})["ids"]
    found = memberships.get({"ids": ids})["list"] if ids else []
    return tuple(dict.fromkeys(m["memberOf"] for m in found))


def identify(directory, user_name, password):
    """An `Identity`. An empty password or an empty name does not reach the directory."""
    if not isinstance(user_name, str) or not user_name.strip():
        return Identity(reason=UNKNOWN_USER)
    if not isinstance(password, str) or not password:
        return Identity(reason=WRONG_PASSWORD)
    user = user_named(directory.entries, user_name)
    if user is None:
        return Identity(reason=UNKNOWN_USER)
    if not is_active(user):
        return Identity(reason=INACTIVE)
    if not directory.passwords.check(user["id"], password):
        return Identity(reason=WRONG_PASSWORD)
    return Identity(user=user, groups=groups_of(directory.memberships, user["id"]))
