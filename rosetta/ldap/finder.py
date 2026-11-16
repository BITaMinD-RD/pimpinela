"""Las preguntas sueltas al directorio, una busqueda cada una: nunca se lee el arbol entero.

Cada una se arma con la tabla del esquema y con los valores de fuera ya escapados (`escape.py`). Devuelve registros del lector, sin traducir.
"""
from . import escape, schema as schemas
from .translate import is_dn, normal_dn

# Donde se busca un id: primero entre las personas, luego entre los grupos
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
        """`(tipo, registro)` de lo que tiene ese id (el del directorio o su DN), o None."""
        for kind in KINDS:
            if is_dn(id):
                # Un DN es su propia base; no se mira fuera de donde se lee ese tipo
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
        """Las personas cuyo campo (`userName`...) dice ese valor en alguno de los atributos que lo dan."""
        attributes = self._schema["people"]["attributes"]
        names = "".join(f"({name}={escape.filter_value(value)})" for name, mapped in attributes.items() if mapped == field)
        return self._search("people", f"(|{names})") if names else []

    def groups_of(self, dn):
        """Los grupos que lista ese DN entre sus miembros, solo con lo que da su id."""
        condition = f"({self._schema['groups']['members']}={escape.filter_value(dn)})"
        return self._search("groups", condition, attributes=list(self._schema["id_attributes"]))
