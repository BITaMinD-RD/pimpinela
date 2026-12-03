"""The list store that also writes: JMAP's `set` and `changes` (RFC 8620, 5.3 and 5.2), on top of what `ListStore` already knows how to read.

As in JMAP, there is no multi-object transaction: in a `set` some go in and others do not (`notCreated`, `notUpdated` and `notDestroyed` say why) and none
is left half done. The state belongs to the whole list, not to each object: `ifInState` fails if anything has changed. What has been changing is kept by its
`Journal` (or, in a database, its own).
An id in `create` is respected if it comes, but whoever creates must use the one that comes back in `created`. An id in `update` and in `destroy` at once: the change is not made
(`willDestroy`) and the deletion is.
"""
import copy
import uuid

from . import journal, patch as patching
from .errors import StoreError, set_error
from .list_store import ListStore


class WritableListStore(ListStore):
    def __init__(self, items=(), conditions=None, sorts=(), new_id=lambda: str(uuid.uuid4()), check=lambda item, before=None: [], storage=None, prepare=lambda item, before=None: item):
        """`new_id`: the id of what is created without one; `check(item, before)`: the fields that are wrong in an object about to be stored (none, it is fine), with the object as it
        was in a change (`None` in a creation) so that it can refuse a change to what only the store may change; `prepare(item, before)`: what is kept of an object that passed `check`
        (the fields the store sets itself, like a date of creation)."""
        super().__init__(items, conditions, sorts, storage)
        self._new_id = new_id
        self._check = check
        self._prepare = prepare

    def set(self, args=None):
        """Creates, changes and removes in one turn. Each object on its own: the one that cannot comes back with its why and the others go on."""
        args = args or {}
        with self._storage.atomic():
            return self._set(args)

    def _set(self, args):
        if_in_state = args.get("ifInState")
        old_state = self.state
        if if_in_state is not None and if_in_state != old_state:
            raise StoreError("stateMismatch")
        result = {"oldState": old_state, "created": {}, "updated": {}, "destroyed": [], "notCreated": {}, "notUpdated": {}, "notDestroyed": {}}
        by_id = {item.get("id"): item for item in self._storage.items()}

        for name, given in (args.get("create") or {}).items():
            obj = {**copy.deepcopy(given), "id": given.get("id") if given.get("id") is not None else self._new_id()}
            wrong = ["id"] if obj["id"] in by_id else self._check(obj, None)
            if wrong:
                result["notCreated"][name] = set_error("invalidProperties", properties=wrong)
                continue
            by_id[obj["id"]] = self._prepare(obj, None)
            result["created"][name] = {"id": obj["id"]}

        dying = set(args.get("destroy") or [])
        for id, change in (args.get("update") or {}).items():
            if id in dying:
                result["notUpdated"][id] = set_error("willDestroy")
            elif id not in by_id:
                result["notUpdated"][id] = set_error("notFound")
            else:
                try:
                    changed = patching.apply(by_id[id], change)
                except StoreError as error:
                    result["notUpdated"][id] = set_error(error.type, str(error))
                    continue
                wrong = ["id"] if changed.get("id") != id else self._check(changed, by_id[id])
                if wrong:
                    result["notUpdated"][id] = set_error("invalidProperties", properties=wrong)
                    continue
                by_id[id] = self._prepare(changed, by_id[id])
                result["updated"][id] = None

        for id in args.get("destroy") or []:
            if by_id.pop(id, None) is None:
                result["notDestroyed"][id] = set_error("notFound")
            else:
                result["destroyed"].append(id)

        created = [made["id"] for made in result["created"].values()]
        records = [(id, what) for what, ids in (("created", created), ("updated", result["updated"]), ("destroyed", result["destroyed"])) for id in ids]
        put = {id: by_id[id] for id in [*created, *result["updated"]] if id in by_id}
        self._storage.commit(put, result["destroyed"], records)
        return {**result, "newState": self.state}

    def changes(self, args):
        """What has been created, changed and removed since a state (`sinceState`, and `maxChanges` if in chunks)."""
        return journal.since(self._storage.log, args.get("sinceState"), args.get("maxChanges"))
