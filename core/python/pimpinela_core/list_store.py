"""A kind of things (the entries and the memberships of contacts, the events and the calendars of events) that is queried with the JMAP verbs (RFC 8620): `get` and `query`.

This is the one for what is read whole, a list in memory (or what `storage` gives, see `storage.py`). It only reads: the one that writes (`set` and `changes`) is `WritableListStore`, which builds on this.
Which fields can be sorted by (`sorts`) is a datum, like what can be filtered (`conditions`): asking for another is `unsupportedSort` (RFC 8620, 5.5).
"""
import copy
import functools

from . import collation, filter as filtering, paging
from .values import is_number
from .errors import StoreError
from .storage import MemoryStorage


def _compare(a, b, sort):
    """What the field does not say goes last in both directions; numbers, as numbers; the rest, as text."""
    for by in sort:
        x, y = a.get(by["property"]), b.get(by["property"])
        if x is None and y is None:
            continue
        if x is None:
            return 1
        if y is None:
            return -1
        order = (x > y) - (x < y) if is_number(x) and is_number(y) else collation.compare(x, y)
        if order:
            return order if by.get("isAscending", True) is not False else -order
    return 0


class ListStore:
    def __init__(self, items=(), conditions=None, sorts=(), storage=None):
        self._storage = MemoryStorage(items) if storage is None else storage
        self._conditions = conditions or {}
        self._sorts = tuple(sorts)

    @property
    def state(self):
        """Where it stands: it changes with each thing that is created, changed or removed."""
        return self._storage.state

    def get(self, args=None):
        """Those with those ids (or all), whole or only with those fields; those that do not exist, in `notFound`."""
        args = args or {}
        ids, properties = args.get("ids"), args.get("properties")
        state, items = self.state, self._storage.items()
        by_id = {item.get("id"): item for item in items}
        found = items if ids is None else [by_id[i] for i in ids if i in by_id]

        def pick(item):
            if properties is None:
                return item
            return {name: item[name] for name in ["id", *properties] if name in item}

        return {
            "state": state,
            "list": copy.deepcopy([pick(item) for item in found]),
            "notFound": [] if ids is None else [i for i in ids if i not in by_id],
        }

    def query(self, args=None):
        """The ids of those that match, in order and in chunks."""
        args = args or {}
        filter, sort = args.get("filter"), args.get("sort")

        state, items = self.state, self._storage.items()
        matches = filtering.matcher(filter, self._conditions, items)
        paging.check(args)
        if sort is not None and not (isinstance(sort, list) and all(isinstance(by, dict) and isinstance(by.get("property"), str) for by in sort)):
            raise StoreError("unsupportedSort")
        unsorted = next((by for by in sort or [] if by["property"] not in self._sorts), None)
        if unsorted:
            raise StoreError("unsupportedSort", f"property {unsorted['property']}")

        found = [item for item in items if matches(item)]
        if sort:
            found.sort(key=functools.cmp_to_key(lambda a, b: _compare(a, b, sort)))
        ids = [item.get("id") for item in found]
        return paging.page(ids, args, state)
