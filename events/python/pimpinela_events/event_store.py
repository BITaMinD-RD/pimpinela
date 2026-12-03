"""The `CalendarEvent` store of the contract of events (`MODEL.md` 3): the four verbs of `WritableListStore` over a list of JSCalendar events, with what is specific to them.

- `get` works out `utcStart` and `utcEnd` (`Times`), and accepts occurrence ids (`<id>#<recurrenceId>`, `Occurrence`) beside the ids of events;
- `query` takes `expandRecurrences` and `timeZone` (which only reads the bounds) beside what `ListStore.query` takes, understands `after` and `before` (`Stretch`), and with `expandRecurrences`
  answers with the occurrence ids of the recurring events inside the stretch; more than `max_expanded_occurrences` of them is `tooManyOccurrences`;
- `set` validates what is written (`CalendarEvent`) and sets `uid`, `created` and `updated`; an occurrence id in `update` or `destroy` is `notFound`, and in `create`, refused.

It asks the calendars store for what an event needs of its calendar: the zone in which an event with no zone is read, and which calendars exist. Without it, the zone is `UTC` and
`calendarIds` is not checked against anything.
"""
import uuid

from pimpinela_core.errors import StoreError
from pimpinela_core.list_store import ListStore
from pimpinela_core.writable_list_store import WritableListStore

from .calendar_event import CalendarEvent
from .conditions import EVENT_CONDITIONS, EVENT_SORT_FIELDS, EVENT_SORTS
from .local_date_time import LocalDateTime
from .occurrence import Occurrence
from .recurrence import Recurrence
from .stretch import Stretch
from .times import Times
from .zone import Zone


def _view(obj, zone, properties):
    """An event or an occurrence with `utcStart` and `utcEnd` if it has a place in time, and only those properties if they are asked for."""
    span = Times.span(obj, zone)
    whole = {**obj, **({"utcStart": LocalDateTime.format_utc(span.start), "utcEnd": LocalDateTime.format_utc(span.end)} if span else {})}
    return whole if properties is None else {name: whole[name] for name in ["id", *properties] if name in whole}


def _zone_of(event, zones):
    """The zone its zoneless times are read in: that of its calendar (the first by id if it is in several), and `UTC` if that has no zone. Never the query's."""
    ids = sorted(event.get("calendarIds") or {})
    return zones.get(ids[0] if ids else None, "UTC")


class EventStore(WritableListStore):
    def __init__(self, items=(), calendars=None, max_expanded_occurrences=1000, new_id=lambda: str(uuid.uuid4()), now=None, storage=None):
        """`items`: the events. `calendars`: the store of the calendars (a `CalendarStore`, or a `WireStore` of them). `max_expanded_occurrences`: how many occurrences one `query` may expand.
        `now`: the UTCDateTime of this write as a function (a test gives a fixed one); the clock by default. `storage`: where the events are kept (`MemoryStorage`, or `SqlStorage`)."""
        super().__init__(items, EVENT_CONDITIONS, EVENT_SORTS, new_id, lambda event, before=None: CalendarEvent.check(event, before, self._known),
                         storage, lambda event, before=None: CalendarEvent.prepare(event, before, now() if now else None))
        self._calendars = calendars
        self._max_expanded = max_expanded_occurrences
        # The ids of the calendars that exist, as of the last time they were read; None if there is no store of calendars
        self._known = None

    def _calendar_zones(self):
        """Reads the calendars: which exist (for `set`) and the zone each says. Returns the zone of each calendar that has one."""
        if not self._calendars:
            return {}
        calendars = self._calendars.get({"properties": ["timeZone"]})["list"]
        self._known = {calendar["id"] for calendar in calendars}
        return {calendar["id"]: calendar["timeZone"] for calendar in calendars if Zone.is_known(calendar.get("timeZone"))}

    def get(self, args=None):
        """`ids` may hold occurrence ids; without them, only whole events. The list is in the order asked. An occurrence is the event with the overrides of its time in (`Occurrence.make`); an excluded
        time, or one the rules do not give, is `notFound`. Fails with `invalidArguments`."""
        args = args or {}
        ids, properties = args.get("ids"), args.get("properties")
        if ids is not None and not (isinstance(ids, list) and all(isinstance(id, str) for id in ids)):
            raise StoreError("invalidArguments", "ids")
        if properties is not None and not (isinstance(properties, list) and all(isinstance(name, str) for name in properties)):
            raise StoreError("invalidArguments", "properties")
        zones = self._calendar_zones()
        wanted = None if ids is None else list(dict.fromkeys(name for id in ids for name in (id, (Occurrence.split(id) or {}).get("eventId", id))))
        events = super().get({"ids": wanted})
        by_id = {event["id"]: event for event in events["list"]}
        listed, not_found = [], []
        for id in by_id if ids is None else ids:
            split = None if id in by_id else Occurrence.split(id)
            base = by_id.get(split["eventId"] if split else id)
            found = None if base is None else Occurrence.of(base, split["recurrenceId"]) if split else base
            if found:
                listed.append(_view(found, _zone_of(base, zones), properties))
            else:
                not_found.append(id)
        return {"state": events["state"], "list": listed, "notFound": not_found}

    def query(self, args=None):
        """As `ListStore.query`, and:

        - `filter`: besides the conditions of `conditions.py`, `after` and `before` (UTCDateTime, `[after, before)`);
        - `sort`: `start` orders the occurrences by their own time, and puts what has none last in both directions;
        - `expandRecurrences`: occurrence ids in place of the ids of the recurring events; needs `after` and `before`;
        - `timeZone`: the zone in which a LocalDateTime `after` or `before` is read (`UTC` without it); it does not change when an event is: a zoneless event is read in its calendar's zone.

        Fails with `invalidArguments` (`expandRecurrences` without both `after` and `before`, a bad `timeZone`, a bad bound), `tooManyOccurrences`, `unsupportedFilter` (also for a recurrence
        rule that has to be gone through and is not understood), `unsupportedSort` and `anchorNotFound`. The answer has `canCalculateChanges` false."""
        args = args or {}
        filter, sort = args.get("filter"), args.get("sort")
        expand, time_zone = args.get("expandRecurrences", False), args.get("timeZone")
        if not isinstance(expand, bool):
            raise StoreError("invalidArguments", "expandRecurrences")
        if time_zone is not None and not Zone.is_known(time_zone):
            raise StoreError("invalidArguments", "timeZone")
        if sort is not None and not (isinstance(sort, list) and all(isinstance(by, dict) and isinstance(by.get("property"), str) for by in sort)):
            raise StoreError("unsupportedSort")
        unsorted = next((by for by in sort or [] if by["property"] not in EVENT_SORTS), None)
        if unsorted:
            raise StoreError("unsupportedSort", f"property {unsorted['property']}")

        query_zone = time_zone or "UTC"
        bounds = Stretch.window(filter, query_zone)
        if expand and (bounds.get("after") is None or bounds.get("before") is None):
            raise StoreError("invalidArguments", "expandRecurrences needs both after and before")
        rewritten = Stretch.rewrite(filter, query_zone)
        zones = self._calendar_zones()
        events = super().get()

        rows = []
        expanded = 0
        for event in events["list"]:
            zone = _zone_of(event, zones)
            recurring = bool(event.get("start")) and Recurrence.is_recurring(event)
            if not (recurring and expand):
                span = Times.span(event, zone)
                rows.append({**event, "@zone": zone, "@baseId": event["id"], "@span": span, "@sort": span.start if span else None, **({"@recurring": True} if recurring else {})})
                continue
            window = Stretch.wall_window(event, event["timeZone"] if isinstance(event.get("timeZone"), str) else zone, bounds)
            for recurrence_id in Recurrence.ids(event, window):
                occurrence = Occurrence.make(event, recurrence_id)
                span = Times.span(occurrence, zone)
                if not Times.in_stretch(span, bounds.get("after"), bounds.get("before")):
                    continue
                expanded += 1
                if expanded > self._max_expanded:
                    raise StoreError("tooManyOccurrences", f"more than {self._max_expanded} occurrences: ask for a shorter stretch")
                rows.append({**occurrence, "@zone": zone, "@baseId": event["id"], "@span": span, "@sort": span.start if span else None})

        view = ListStore(rows, EVENT_CONDITIONS, EVENT_SORT_FIELDS.values())
        inner = {name: value for name, value in args.items() if name not in ("expandRecurrences", "timeZone")}
        inner["filter"] = rewritten
        if sort:
            inner["sort"] = [{**by, "property": EVENT_SORT_FIELDS[by["property"]]} for by in sort]
        return {**view.query(inner), "queryState": events["state"]}

    def set(self, args=None):
        self._calendar_zones()
        return super().set(args)
