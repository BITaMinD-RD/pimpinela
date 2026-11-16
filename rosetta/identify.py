"""Entrar: quien es este usuario y en que grupos esta, sobre cualquier directorio con `entries`, `memberships` y `passwords`.

El directorio es lo que se da: dos almacenes (`get` y `query`) y un puerto `passwords.check(user_id, password) -> bool`. Pueden ser de una lista en memoria, de LDAP o de otra cosa.
Aqui no se registra nada: si falla, el resultado dice por que (`reason`) y quien llama decide si lo anota. La contrasena solo cruza por `check`: no esta en el resultado.
Lo que cada grupo deja hacer no es de aqui: es de cada aplicacion.
"""
from dataclasses import dataclass

from .entry import is_active

USER_ROLE = "user"

# Por que no entro
UNKNOWN_USER = "unknownUser"
INACTIVE = "inactive"
WRONG_PASSWORD = "wrongPassword"


@dataclass(frozen=True)
class Identity:
    """`user` (la entrada) y `groups` (ids de los grupos, subiendo por la jerarquia) si entro; si no, `reason`."""

    user: dict = None
    groups: tuple = ()
    reason: str = None

    @property
    def ok(self):
        return self.reason is None


def user_named(entries, user_name):
    """La entrada con rol `user` de ese nombre, o None si no hay o hay mas de una. Es lo que usa `identify`, para quien necesita encontrar a un usuario sin entrar."""
    ids = entries.query({"filter": {"userName": user_name}})["ids"]
    found = entries.get({"ids": ids})["list"] if ids else []
    users = [entry for entry in found if USER_ROLE in entry.get("roles", [])]
    return users[0] if len(users) == 1 else None


def groups_of(memberships, user_id):
    """Los ids de los grupos de una entrada, subiendo por la jerarquia, sin repetir."""
    ids = memberships.query({"filter": {"memberDeep": user_id}})["ids"]
    found = memberships.get({"ids": ids})["list"] if ids else []
    return tuple(dict.fromkeys(m["memberOf"] for m in found))


def identify(directory, user_name, password):
    """Un `Identity`. Una contrasena vacia o un nombre vacio no llegan al directorio."""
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
