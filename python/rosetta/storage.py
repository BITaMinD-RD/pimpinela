"""Where a list store keeps its things: the port shared by `ListStore` and `WritableListStore`, and its in-memory version.

A storage (the port) gives: `items()` (the things, in order), `state`, `since(...)`/`log` (the change record, see `journal.py`), `atomic()` (a context:
what is read and written inside is a single transaction, and if anything throws nothing is left) and `commit(put, remove, records)` (what a `set` leaves: the things that
remain, those that are removed and the records, together). The logic of `set`, of the changes, of the filter, of the order and of the pages belongs to the stores, only once.
"""
import contextlib
import copy

from . import journal


class MemoryStorage:
    def __init__(self, items=()):
        self._items = {item.get("id"): item for item in copy.deepcopy(list(items))}
        self.log = journal.Journal()

    @property
    def state(self):
        return journal.state(self.log)

    def items(self):
        return list(self._items.values())

    def atomic(self):
        """In memory `commit` writes everything at the end and there is nobody else: nothing is needed."""
        return contextlib.nullcontext()

    def commit(self, put, remove, records):
        self._items.update(put)
        for id in remove:
            self._items.pop(id, None)
        self.log.record(records)
