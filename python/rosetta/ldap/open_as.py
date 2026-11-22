"""Signing in without a service account: the application connects to the directory as the user themselves and reads with that connection.

`connect(dn, password) -> reader or None` is supplied by whoever calls (`ldap3_io.make_connect`); None means the directory rejected the bind.
The DN comes from a template (`uid={username},ou=people,dc=example,dc=test`) with the name escaped for a DN.
What it returns works for `identify`: `entries`, `memberships` and `passwords`. The password is not kept: the port only remembers which DN was verified.
"""
from . import escape
from .lookup import LdapLookup
from .translate import normal_dn

USER_NAME_SLOT = "{username}"


class BoundPasswords:
    def __init__(self, dn_of, bound_dn):
        """`dn_of(id) -> DN or None`; `bound_dn` is the DN with which the directory already accepted the bind."""
        self._dn_of = dn_of
        self._bound_dn = bound_dn

    def check(self, user_id, password):
        """True if that id is the user who already signed in. The password was already checked by the bind: here it is only required to exist."""
        dn = self._dn_of(user_id)
        return bool(password) and dn is not None and normal_dn(dn) == normal_dn(self._bound_dn)


class BoundDirectory:
    def __init__(self, lookup, bound_dn):
        self.entries = lookup.entries
        self.memberships = lookup.memberships
        self.passwords = BoundPasswords(lookup.dn_of, bound_dn)


def open_as(connect, dn_template, user_name, password, schema=None):
    """The directory as seen by that user, or None if it does not let them in. An empty name or password does not reach `connect` (LDAP would take an anonymous bind as valid)."""
    if not isinstance(user_name, str) or not user_name.strip() or not isinstance(password, str) or not password:
        return None
    dn = dn_template.replace(USER_NAME_SLOT, escape.dn_value(user_name.strip()))
    reader = connect(dn, password)
    return None if reader is None else BoundDirectory(LdapLookup(reader, schema), dn)
