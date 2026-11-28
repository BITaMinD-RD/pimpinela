"""The directory answering loose questions, without reading it whole: `entries` and `memberships` in the shape of `ListStore` (`get` and `query`), but each question is an LDAP search.

It is for whoever only identifies users (who does not need the snapshot of `LdapDirectory`). It only knows what the tables below say;
anything else (another filter, an operator, sorting) is `unsupportedFilter` or `unsupportedSort`, as the contract allows. Paging is the usual one (`paging.py`).
"""
import secrets

from pimpinela_core import paging
from pimpinela_core.errors import StoreError
from pimpinela_core.list_store import ListStore

from ..entry import account_key
from . import schema as schemas
from .finder import Finder
from .translate import entry_id, entry_of, membership_of, normal_dn

# What can be asked of the entries: filter -> field of the entry that is searched
ENTRY_FILTERS = {"userName": "userName"}
# And of the memberships: filter -> how many levels of groups are climbed (`memberDeep` climbs through the groups of the groups, with a limit)
MAX_DEPTH = 10
MEMBERSHIP_FILTERS = {"member": 1, "memberDeep": MAX_DEPTH}
# The memberships that were answered and `get` can still give: their id does not say anyone's DN, it is only known from having searched for them
MAX_REMEMBERED = 1000


def _asked(args, table):
    """`(filter name, value)` if it is a question that can be answered; otherwise, the contract's error."""
    paging.check(args)
    filter = args.get("filter")
    if filter is not None and not isinstance(filter, dict):
        raise StoreError("invalidArguments", "filter")
    # Without a filter, or with an operator or several conditions, everything would have to be read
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
        """The entries with those ids (uuid or DN), one search per id; those that are not there, in `notFound`."""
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
        # The directory may compare ignoring case or not: here always as `account_key`
        ids = [entry["id"] for entry in entries if account_key(entry.get(field)) == wanted]
        return paging.page(ids, args, f"{self._token}:0")


class MembershipLookup:
    def __init__(self, finder, schema):
        self._finder = finder
        self._schema = schema
        self._token = secrets.token_hex(4)
        self._seen = {}

    def _walk(self, id, depth):
        """The groups of that id and, `depth` times, those of those groups; a group already seen is not climbed again, so a circle ends."""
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
        """The memberships that were answered recently with those ids; the rest, in `notFound`."""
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
        """The DN of what has that id, or None."""
        hit = self._finder.find(id)
        return None if hit is None else hit[1]["dn"]
