import json
import sqlite3

from pimpinela_core import compliance
from pimpinela_core.sql_storage import SqlStorage
from pimpinela_core.wire import WireStore, handle

from pimpinela_events import CAPABILITY
from pimpinela_events.calendar_store import CalendarStore
from pimpinela_events.event_store import EventStore

from .data import DATA

# The kind of each table of conditions, as the application passes the stores to `handle` (`events/spec/WIRE.md`)
KINDS = {"events": "CalendarEvent", "calendars": "Calendar"}
READ_VERBS = {"get", "query"}
ALL_VERBS = {"get", "query", "set", "changes"}
# What a store has to be able to do for the cases that say `optional`
FEATURES = {"recurrence"}


def local(items, conditions):
    """The store of the case, over the items as they are (the cases load their items without `set`, one collection each, so the events have no calendars to look at)."""
    return EventStore(items) if conditions == "events" else CalendarStore(items)


def in_sql(items, conditions):
    """The same over a fresh in-memory database, with the items already in it (without a record: that is how a case starts)."""
    storage = SqlStorage(sqlite3.connect(":memory:"), KINDS[conditions])
    with storage.atomic():
        storage.commit({item["id"]: item for item in items}, [], [])
    return EventStore(storage=storage) if conditions == "events" else CalendarStore(storage=storage)


def through_the_wire(items, conditions):
    """Store -> `handle` -> `WireStore`, with one JSON going and another coming back in between: only what fits in JSON crosses."""
    stores = {KINDS[conditions]: local(items, conditions)}

    def send(request):
        return json.loads(json.dumps(handle(json.loads(json.dumps(request)), stores, {CAPABILITY})))

    return WireStore(send, KINDS[conditions], CAPABILITY)


class ReadOnly:
    """A store that only reads: neither `set` nor `changes`."""

    def __init__(self, store):
        self.get, self.query = store.get, store.query


class IgnoresClientIds:
    """One whose ids are set by its engine: it ignores the `id` an object brings in `create`."""

    def __init__(self, store):
        self._store = store
        self.get, self.query, self.changes = store.get, store.query, store.changes

    def set(self, args=None):
        args = dict(args or {})
        if args.get("create"):
            args["create"] = {name: {key: value for key, value in obj.items() if key != "id"} for name, obj in args["create"].items()}
        return self._store.set(args)


def wrapped(wrapper):
    return lambda items, conditions: wrapper(local(items, conditions))


def summary(label, results):
    ran = [r for r in results if r["status"] != "skipped"]
    skipped = [r for r in results if r["status"] == "skipped"]
    failed = [f"{r['name']}: {r['error']}" for r in ran if r["status"] == "failed"]
    print(f"\ncompliance ({label}): {len(ran)} ran, {len(ran) - len(failed)} passed, {len(skipped)} skipped (of {len(results)})")
    return ran, skipped, failed


def test_every_case_passes_on_the_stores():
    results = compliance.run(DATA, local, features=FEATURES, verbs=ALL_VERBS)
    ran, skipped, failed = summary("stores", results)
    assert failed == []
    assert (len(ran), len(skipped)) == (22, 0)


def test_every_case_passes_on_the_stores_over_sqlite():
    results = compliance.run(DATA, in_sql, features=FEATURES, verbs=ALL_VERBS)
    ran, skipped, failed = summary("sql", results)
    assert failed == []
    assert (len(ran), len(skipped)) == (22, 0)


def test_every_case_passes_through_the_wire():
    results = compliance.run(DATA, through_the_wire, features=FEATURES, verbs=ALL_VERBS)
    ran, skipped, failed = summary("wire", results)
    assert failed == []
    assert (len(ran), len(skipped)) == (22, 0)


def test_a_store_without_recurrence_skips_the_cases_that_need_it():
    results = compliance.run(DATA, local, features=set(), verbs=ALL_VERBS)
    ran, skipped, failed = summary("without recurrence", results)
    assert failed == []
    wanted = [case["name"] for case in DATA["cases"] if case.get("optional") == "recurrence"]
    assert len(wanted) == 7
    assert sorted(result["name"] for result in skipped) == sorted(wanted)


def test_a_read_only_store_passes_the_read_cases_and_skips_those_that_write():
    results = compliance.run(DATA, wrapped(ReadOnly), features=FEATURES, verbs=READ_VERBS)
    ran, skipped, failed = summary("read only", results)
    assert failed == []
    assert len(ran) > 0 and len(skipped) > 0
    assert len(results) == len(ran) + len(skipped)


def test_a_store_that_ignores_client_ids_passes_every_case_because_none_is_about_client_id():
    results = compliance.run(DATA, wrapped(IgnoresClientIds), features=FEATURES, verbs=ALL_VERBS)
    ran, skipped, failed = summary("ignores client ids", results)
    assert failed == []
    assert (len(ran), len(skipped)) == (22, 0)
    assert not [case for case in DATA["cases"] if case.get("optional") == "clientId"]
