"""El directorio como dos almacenes de Rosetta, `entries` y `memberships`, y su puerto de contrasenas.

El lector es el unico que toca LDAP: `search(base, filter, attributes) -> [{"dn", "attributes": {nombre: valor o lista}}]`.
Lee al construirse y de nuevo en cada `refresh()`: cada lectura es una foto, y el almacen de antes no se toca (pedir `entries` otra vez da el nuevo).
"""
from ..conditions import store_setup
from ..list_store import ListStore
from . import schema as schemas
from .translate import translate


class LdapDirectory:
    def __init__(self, reader, schema=None):
        self._reader = reader
        self._schema = schema or schemas.DEFAULT_SCHEMA
        self.refresh()

    def refresh(self):
        read = lambda kind: self._reader.search(
            self._schema[kind].get("base", self._schema["base"]), self._schema[kind]["filter"], schemas.attributes_to_read(self._schema, kind))
        entries, memberships, self._dns = translate(read("people"), read("groups"), self._schema)
        self._entries = ListStore(entries, *store_setup("entries"))
        self._memberships = ListStore(memberships, *store_setup("memberships"))

    @property
    def entries(self):
        return self._entries

    @property
    def memberships(self):
        return self._memberships

    def dn_of(self, id):
        """El DN de una entrada que se leyo, o None."""
        return self._dns.get(id)
