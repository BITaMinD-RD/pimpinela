"""The password port: asks the directory whether a password belongs to a user, doing a bind with their DN.

The password only crosses through `check`: it is not kept, not logged and does not go in any message. There is no `set` here.
"""


class PasswordCheck:
    def __init__(self, dn_of, bind):
        """`dn_of(id) -> DN or None`; `bind(dn, password) -> bool`, from whoever calls."""
        self._dn_of = dn_of
        self._bind = bind

    def check(self, user_id, password):
        # A bind with an empty password is anonymous and LDAP takes it as valid: it never reaches bind
        if not password:
            return False
        dn = self._dn_of(user_id)
        return dn is not None and bool(self._bind(dn, password))
