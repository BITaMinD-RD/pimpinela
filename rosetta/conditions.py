"""Lo que se puede preguntar de una entrada y de una pertenencia al buscar, y por que se puede ordenar, como datos.

Cada condicion por su nombre, con lo que comprueba sobre el json guardado. Una condicion nueva es una linea mas.
"""
import math

from .entry import account_key, is_active
from .filter import has_text
from .membership import is_loose, reach

# El `kind` de JSContact (RFC 9553, 2.1.4) de cada rol
KIND_OF_ROLE = {"person": "individual", "organization": "org", "team": "group", "site": "location", "user": "individual"}

# Los campos de una entrada por los que se puede ordenar, y los de una pertenencia
ENTRY_SORTS = ("name", "familyName", "userName", "lat", "lon")
MEMBERSHIP_SORTS = ("member", "memberOf", "roleName", "position", "pref")


def list_texts(entry, name):
    """Lo que dice una de sus listas (`telephone`, `email`...), con su etiqueta."""
    return [part for item in entry.get(name) or [] for part in (item.get("value"), item.get("type"))]


def address_texts(entry):
    return list((entry.get("address") or {}).values())


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def is_located(entry):
    return is_number(entry.get("lat")) and is_number(entry.get("lon"))


def meters_between(a, b):
    """Metros en linea recta."""
    lat_a, lat_b = math.radians(a["lat"]), math.radians(b["lat"])
    h = math.sin((lat_b - lat_a) / 2) ** 2 + math.cos(lat_a) * math.cos(lat_b) * math.sin(math.radians(b["lon"] - a["lon"]) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def source_matches(entry, wanted):
    """`{provider, ref?}`: lo que ese proveedor conoce y, con `ref`, lo que alli tiene ese id."""
    return any(
        s.get("provider") == wanted.get("provider") and ("ref" not in wanted or str(s.get("ref")) == str(wanted["ref"]))
        for s in entry.get("sources") or []
    )


ENTRY_CONDITIONS = {
    "uid": lambda entry, id: entry.get("id") == id,
    "kind": lambda entry, kind: any(KIND_OF_ROLE.get(role) == kind for role in entry.get("roles") or []),
    "text": lambda entry, query: has_text(
        [entry.get("name"), entry.get("familyName"), *address_texts(entry),
         *[t for name in ("telephone", "email", "url", "additionalProperty") for t in list_texts(entry, name)]], query),
    "name": lambda entry, query: has_text([entry.get("name"), entry.get("familyName")], query),
    "email": lambda entry, query: has_text(list_texts(entry, "email"), query),
    "phone": lambda entry, query: has_text(list_texts(entry, "telephone"), query),
    "address": lambda entry, query: has_text(address_texts(entry), query),
    # Lo de aqui
    "role": lambda entry, role: role in (entry.get("roles") or []),
    "source": source_matches,
    "userName": lambda entry, name: entry.get("userName") is not None and account_key(entry["userName"]) == account_key(name),
    "active": lambda entry, yes: is_active(entry) == yes,
    "located": lambda entry, yes: is_located(entry) == yes,
    "near": lambda entry, near: is_located(entry) and meters_between(entry, near) <= near["meters"],
}


def membership_conditions(loose_roles):
    """Las de una pertenencia; `memberDeep` y `memberOfDeep` miran la lista entera y no siguen las sueltas."""

    def deep(direction, own):
        def prepare(items, id):
            reached = reach(items, id, direction, loose_roles)
            return lambda m: not is_loose(m, loose_roles) and m.get(own) in reached
        return {"prepare": prepare}

    return {
        "member": lambda m, id: m.get("member") == id,
        "memberOf": lambda m, id: m.get("memberOf") == id,
        "roleName": lambda m, role: m.get("roleName") == role,
        # sus pertenencias y las de todos los grupos en los que esta
        "memberDeep": deep("up", "member"),
        # las que entran en ese grupo y en todos los que cuelgan de el
        "memberOfDeep": deep("down", "memberOf"),
    }


def store_setup(kind, loose_roles=()):
    """Las condiciones y los campos ordenables de `entries` o de `memberships`."""
    if kind == "entries":
        return ENTRY_CONDITIONS, ENTRY_SORTS
    if kind == "memberships":
        return membership_conditions(frozenset(loose_roles)), MEMBERSHIP_SORTS
    raise ValueError(f"unknown kind of conditions: {kind}")
