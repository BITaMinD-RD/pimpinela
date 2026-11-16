"""De lo que dice el directorio a entradas y pertenencias de Rosetta, guiado por la tabla del esquema (`schema.py`).

Los registros son los del lector: `{"dn", "attributes"}`. Los nombres de atributo no distinguen mayusculas, como en LDAP.
"""
import re


def normal_dn(dn):
    """Un DN comparable: sin mayusculas ni espacios alrededor de las comas y los iguales."""
    return re.sub(r"\s*([,=])\s*", r"\1", str(dn).strip()).lower()


def values(record, name):
    """Lo que dice el atributo, siempre como lista."""
    wanted = name.lower()
    for key, value in record["attributes"].items():
        if key.lower() == wanted:
            return [] if value is None else [str(v) for v in (value if isinstance(value, (list, tuple)) else [value])]
    return []


def entry_id(record, schema):
    """El id estable: el del directorio si lo tiene, y si no, el DN."""
    return next((found[0] for name in schema["id_attributes"] if (found := values(record, name))), record["dn"])


def is_disabled(record, schema):
    disabled = schema["disabled"]
    found = values(record, disabled["attribute"])
    return bool(found) and found[0].lstrip("-").isdigit() and int(found[0]) & disabled["mask"] != 0


def entry_of(record, part, schema, flags=False):
    """Una entrada con sus roles y un campo por cada atributo de la tabla; `flags` es solo de las personas (`active`)."""
    entry = {"id": entry_id(record, schema), "roles": list(part["roles"])}
    for attribute, field in part["attributes"].items():
        found = values(record, attribute)
        if field in schema["list_fields"]:
            entry[field] = [*entry.get(field, []), *({"value": v} for v in found)]
        elif found and field not in entry:
            entry[field] = found[0]
    if flags and is_disabled(record, schema):
        entry["active"] = False
    return {key: value for key, value in entry.items() if value != []}


def membership_id(member, group):
    return f"{member}--{group}"


def membership_of(member, group):
    """Una pertenencia entre dos ids de entrada."""
    return {"id": membership_id(member, group), "member": member, "memberOf": group}


def is_dn(text):
    """Si un id es un DN y no un id del directorio: lleva `atributo=valor`, que un uuid no."""
    return "=" in str(text)


def translate(people, groups, schema):
    """`(entradas, pertenencias, dns)`: los `dns` dicen el DN de cada id. Un miembro que no esta en lo leido no da pertenencia."""
    entries = [entry_of(record, schema["people"], schema, flags=True) for record in people]
    entries += [entry_of(record, schema["groups"], schema) for record in groups]
    dns = {entry["id"]: record["dn"] for entry, record in zip(entries, [*people, *groups])}
    by_dn = {normal_dn(dn): id for id, dn in dns.items()}
    memberships = []
    for record in groups:
        group = entry_id(record, schema)
        for dn in values(record, schema["groups"]["members"]):
            member = by_dn.get(normal_dn(dn))
            if member is not None:
                memberships.append(membership_of(member, group))
    return entries, memberships, dns
