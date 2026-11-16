"""El directorio contestando preguntas sueltas, sin leerlo entero: `entries` y `memberships` con la forma de `ListStore` (`get` y `query`), pero cada pregunta es una busqueda LDAP.

Es para quien solo identifica usuarios (que no necesita la foto de `LdapDirectory`). Solo sabe lo que dicen las tablas de abajo;
lo demas (otro filtro, un operador, ordenar) es `unsupportedFilter` o `unsupportedSort`, como permite el contrato. La paginacion es la de siempre (`paging.py`).
"""
import secrets

from .. import paging
from ..entry import account_key
from ..errors import StoreError
from ..list_store import ListStore
from . import schema as schemas
from .finder import Finder
from .translate import entry_id, entry_of, membership_of, normal_dn

# Que se puede preguntar de las entradas: filtro -> campo de la entrada que se busca
ENTRY_FILTERS = {"userName": "userName"}
# Y de las pertenencias: filtro -> cuantos niveles de grupos se suben (`memberDeep` sube por los grupos de los grupos, con tope)
MAX_DEPTH = 10
MEMBERSHIP_FILTERS = {"member": 1, "memberDeep": MAX_DEPTH}
# Las pertenencias que se contestaron y `get` aun puede dar: su id no dice DN de nadie, solo se sabe por haberlas buscado
MAX_REMEMBERED = 1000


def _asked(args, table):
    """`(nombre del filtro, valor)` si es una pregunta que se sabe contestar; si no, el error del contrato."""
    paging.check(args)
    filter = args.get("filter")
    if filter is not None and not isinstance(filter, dict):
        raise StoreError("invalidArguments", "filter")
    # Sin filtro, o con un operador o varias condiciones, habria que leerlo todo
    if not filter or len(filter) != 1 or next(iter(filter)) not in table:
        raise StoreError("unsupportedFilter", ", ".join(filter or ["no filter"]))
    if args.get("sort"):
        raise StoreError("unsupportedSort")
    (name, value), = filter.items()
    if not isinstance(value, str):
        raise StoreError("invalidArguments", name)
    return name, value


class EntryLookup:
    def __init__(self, finder, schema):
        self._finder = finder
        self._schema = schema
        self._token = secrets.token_hex(4)

    def _entry(self, kind, record):
        return entry_of(record, self._schema[kind], self._schema, flags=kind == "people")

    def get(self, args=None):
        """Las entradas con esos ids (uuid o DN), una busqueda por id; los que no hay, en `notFound`."""
        args = args or {}
        ids = args.get("ids")
        if not isinstance(ids, list):
            raise StoreError("invalidArguments", "ids")
        found, missing = {}, []
        for id in ids:
            hit = self._finder.find(id)
            if hit is None:
                missing.append(id)
            else:
                entry = self._entry(*hit)
                found[entry["id"]] = entry
        answer = ListStore(found.values()).get({"properties": args.get("properties")})
        answer["notFound"] = missing
        return answer

    def query(self, args=None):
        args = args or {}
        name, value = _asked(args, ENTRY_FILTERS)
        field = ENTRY_FILTERS[name]
        wanted = account_key(value)
        entries = [self._entry("people", record) for record in self._finder.people_with(field, value.strip()) if wanted]
        # El directorio puede comparar sin mayusculas o con ellas: aqui siempre como `account_key`
        ids = [entry["id"] for entry in entries if account_key(entry.get(field)) == wanted]
        return paging.page(ids, args, f"{self._token}:0")


class MembershipLookup:
    def __init__(self, finder, schema):
        self._finder = finder
        self._schema = schema
        self._token = secrets.token_hex(4)
        self._seen = {}

    def _walk(self, id, depth):
        """Los grupos de ese id y, `depth` veces, los de esos grupos; un grupo ya visto no se vuelve a subir, asi que un circulo acaba."""
        hit = self._finder.find(id)
        if hit is None:
            return []
        _, record = hit
        visited, found = {normal_dn(record["dn"])}, []
        frontier = [(entry_id(record, self._schema), record["dn"])]
        for _ in range(depth):
            above = []
            for member, dn in frontier:
                for group in self._finder.groups_of(dn):
                    found.append(membership_of(member, entry_id(group, self._schema)))
                    if normal_dn(group["dn"]) not in visited:
                        visited.add(normal_dn(group["dn"]))
                        above.append((found[-1]["memberOf"], group["dn"]))
            frontier = above
        return found

    def get(self, args=None):
        """Las pertenencias que se contestaron hace poco con esos ids; las demas, en `notFound`."""
        args = args or {}
        ids = args.get("ids")
        if not isinstance(ids, list):
            raise StoreError("invalidArguments", "ids")
        answer = ListStore([self._seen[id] for id in dict.fromkeys(ids) if id in self._seen]).get({"properties": args.get("properties")})
        answer["notFound"] = [id for id in ids if id not in self._seen]
        return answer

    def query(self, args=None):
        args = args or {}
        name, value = _asked(args, MEMBERSHIP_FILTERS)
        found = self._walk(value, MEMBERSHIP_FILTERS[name])
        for membership in found:
            self._seen[membership["id"]] = membership
        for old in list(self._seen)[:-MAX_REMEMBERED]:
            del self._seen[old]
        return paging.page([m["id"] for m in found], args, f"{self._token}:0")


class LdapLookup:
    def __init__(self, reader, schema=None):
        schema = schema or schemas.DEFAULT_SCHEMA
        self._schema = schema
        self._finder = Finder(reader, schema)
        self.entries = EntryLookup(self._finder, schema)
        self.memberships = MembershipLookup(self._finder, schema)

    def dn_of(self, id):
        """El DN de lo que tiene ese id, o None."""
        hit = self._finder.find(id)
        return None if hit is None else hit[1]["dn"]
