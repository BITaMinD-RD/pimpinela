"""The only thing that really touches LDAP, over `ldap3`, which is imported on use: the package works without it. It is not tested here (there is no `ldap3` or server).

It receives an already authenticated `ldap3` connection (`ldap3.Connection`): how it connects and with which account it reads is up to whoever calls.
"""


class Ldap3Reader:
    def __init__(self, connection):
        import ldap3  # noqa: F401  fails here, not on importing the package
        self._connection = connection

    def search(self, base, filter, attributes):
        found = self._connection.extend.standard.paged_search(base, filter, attributes=attributes, paged_size=500, generator=True)
        return [{"dn": item["dn"], "attributes": dict(item["attributes"])} for item in found if item.get("type") == "searchResEntry"]

    def close(self):
        self._connection.unbind()


def make_bind(server):
    """`bind(dn, password) -> bool` with a new connection to the server for each check; it keeps nothing of the password."""
    import ldap3
    from ldap3.core.exceptions import LDAPException

    def bind(dn, password):
        connection = ldap3.Connection(server, user=dn, password=password)
        try:
            return bool(connection.bind())
        except LDAPException:
            return False
        finally:
            connection.unbind()

    return bind


def make_connect(server):
    """`connect(dn, password) -> reader or None`: a bind as that user and, if the directory accepts it, a reader with that connection. Whoever receives it closes it with `close()`."""
    import ldap3
    from ldap3.core.exceptions import LDAPException

    def connect(dn, password):
        connection = ldap3.Connection(server, user=dn, password=password)
        try:
            bound = connection.bind()
        except LDAPException:
            bound = False
        if not bound:
            connection.unbind()
            return None
        return Ldap3Reader(connection)

    return connect
