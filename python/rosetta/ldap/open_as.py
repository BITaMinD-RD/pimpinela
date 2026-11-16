"""Entrar sin cuenta de servicio: la aplicacion se conecta al directorio como el propio usuario y lee con esa conexion.

`connect(dn, password) -> lector o None` lo pone quien llama (`ldap3_io.make_connect`); None es que el directorio rechazo el bind.
El DN sale de una plantilla (`uid={username},ou=people,dc=example,dc=test`) con el nombre escapado para un DN.
Lo que devuelve sirve para `identify`: `entries`, `memberships` y `passwords`. La contrasena no se guarda: el puerto solo recuerda que DN se verifico.
"""
from . import escape
from .lookup import LdapLookup
from .translate import normal_dn

USER_NAME_SLOT = "{username}"


class BoundPasswords:
    def __init__(self, dn_of, bound_dn):
        """`dn_of(id) -> DN o None`; `bound_dn` es el DN con el que el directorio ya acepto el bind."""
        self._dn_of = dn_of
        self._bound_dn = bound_dn

    def check(self, user_id, password):
        """Cierto si ese id es el usuario que ya entro. La contrasena ya la comprobo el bind: aqui solo se exige que la haya."""
        dn = self._dn_of(user_id)
        return bool(password) and dn is not None and normal_dn(dn) == normal_dn(self._bound_dn)


class BoundDirectory:
    def __init__(self, lookup, bound_dn):
        self.entries = lookup.entries
        self.memberships = lookup.memberships
        self.passwords = BoundPasswords(lookup.dn_of, bound_dn)


def open_as(connect, dn_template, user_name, password, schema=None):
    """El directorio visto por ese usuario, o None si no entra. Un nombre o una contrasena vacios no llegan a `connect` (LDAP daria por bueno un bind anonimo)."""
    if not isinstance(user_name, str) or not user_name.strip() or not isinstance(password, str) or not password:
        return None
    dn = dn_template.replace(USER_NAME_SLOT, escape.dn_value(user_name.strip()))
    reader = connect(dn, password)
    return None if reader is None else BoundDirectory(LdapLookup(reader, schema), dn)
