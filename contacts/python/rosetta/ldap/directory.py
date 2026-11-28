"""The directory as two Rosetta stores, `entries` and `memberships`, and its password port.

The reader is the only one that touches LDAP: `search(base, filter, attributes) -> [{"dn", "attributes": {name: value or list}}]`.
It reads when built and again on each `refresh()`: each read is a snapshot, and the earlier store is not touched (asking for `entries` again gives the new one).
"""
from pimpinela_core.list_store import ListStore

from ..conditions import store_setup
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
        """The DN of an entry that was read, or None."""
        return self._dns.get(id)
