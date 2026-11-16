"""Lo unico que toca LDAP de verdad, sobre `ldap3`, que se importa al usarlo: el paquete funciona sin el. No se prueba aqui (no hay `ldap3` ni servidor).

Recibe una conexion de `ldap3` ya autenticada (`ldap3.Connection`): como se conecta y con que cuenta lee es cosa de quien llama.
"""


class Ldap3Reader:
    def __init__(self, connection):
        import ldap3  # noqa: F401  falla aqui, no al importar el paquete
        self._connection = connection

    def search(self, base, filter, attributes):
        found = self._connection.extend.standard.paged_search(base, filter, attributes=attributes, paged_size=500, generator=True)
        return [{"dn": item["dn"], "attributes": dict(item["attributes"])} for item in found if item.get("type") == "searchResEntry"]

    def close(self):
        self._connection.unbind()


def make_bind(server):
    """`bind(dn, password) -> bool` con una conexion nueva al servidor por cada comprobacion; no guarda nada de la contrasena."""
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
    """`connect(dn, password) -> lector o None`: un bind como ese usuario y, si el directorio lo acepta, un lector con esa conexion. Quien lo recibe lo cierra con `close()`."""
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
