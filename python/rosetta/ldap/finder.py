"""The loose questions to the directory, one search each: the whole tree is never read.

Each one is built with the schema table and with the outside values already escaped (`escape.py`). It returns reader records, untranslated.
"""
from . import escape, schema as schemas
from .translate import is_dn, normal_dn

# Where an id is looked up: first among the people, then among the groups
KINDS = ("people", "groups")


class Finder:
    def __init__(self, reader, schema):
        self._reader = reader
        self._schema = schema

    def _base(self, kind):
        return self._schema[kind].get("base", self._schema["base"])

    def _search(self, kind, condition=None, base=None, attributes=None):
        filter = self._schema[kind]["filter"]
        return self._reader.search(
            base or self._base(kind), filter if condition is None else f"(&{filter}{condition})",
            attributes or schemas.attributes_to_read(self._schema, kind))

    def find(self, id):
        """`(type, record)` of what has that id (the directory's or its DN), or None."""
        for kind in KINDS:
            if is_dn(id):
                # A DN is its own base; it is not looked at outside where that type is read
                if not normal_dn(id).endswith(normal_dn(self._base(kind))):
                    continue
                found = [r for r in self._search(kind, base=id) if normal_dn(r["dn"]) == normal_dn(id)]
            else:
                names = "".join(f"({name}={escape.filter_value(id)})" for name in self._schema["id_attributes"])
                found = self._search(kind, f"(|{names})") if names else []
            if found:
                return kind, found[0]
        return None

    def people_with(self, field, value):
        """The people whose field (`userName`...) says that value in any of the attributes that give it."""
        attributes = self._schema["people"]["attributes"]
        names = "".join(f"({name}={escape.filter_value(value)})" for name, mapped in attributes.items() if mapped == field)
        return self._search("people", f"(|{names})") if names else []

    def groups_of(self, dn):
        """The groups that list that DN among their members, only with what gives their id."""
        condition = f"({self._schema['groups']['members']}={escape.filter_value(dn)})"
        return self._search("groups", condition, attributes=list(self._schema["id_attributes"]))
