# pimpinela-events (Python)

The Python side of Pimpinela events: a store of **calendars and JSCalendar events** (RFC 8984) that fulfils the contract in [`../spec/`](../spec/) ([`MODEL.md`](../spec/MODEL.md),
[`WIRE.md`](../spec/WIRE.md)) and passes its 22 compliance cases, the same as [`../js`](../js/) does and with the same behaviour. It is built on `pimpinela-core` (`core/python`: `WritableListStore`, `SqlStorage`,
`patch`, `filter`, `wire`, the case reader `compliance`), the way [`contacts`](../../contacts/python/) is: this package brings the tables of conditions and sorts, the validation and what is specific to time,
and core brings the four verbs. Standard library only: the time zone database is the platform's (`zoneinfo`), and the whole `RecurrenceRule` of RFC 5545 is expanded here, with no `dateutil`.
Capability `urn:pimpinela:events` (`pimpinela_events.CAPABILITY`).

```python
from pimpinela_events.calendar_store import CalendarStore
from pimpinela_events.event_store import EventStore

calendars = CalendarStore([{"id": "cal", "name": "Personal", "timeZone": "Europe/Madrid"}])
events = EventStore(calendars=calendars)                       # or EventStore(items, calendars, storage=SqlStorage(connection, "events"))
events.set({"create": {"a": {"title": "Swimming", "start": "2026-11-30T18:00:00", "timeZone": "Europe/Madrid", "duration": "PT1H",
                             "recurrenceRules": [{"frequency": "weekly", "count": 5}], "calendarIds": {"cal": True}}}})
events.query({"filter": {"after": "2026-12-01T00:00:00Z", "before": "2026-12-15T00:00:00Z"}, "expandRecurrences": True})
# {"ids": ["<id>#2026-12-07T18:00:00", "<id>#2026-12-14T18:00:00"], ...}
events.get({"ids": ["<id>#2026-12-07T18:00:00"], "properties": ["title", "start", "utcStart"]})
```

`EventStore` and `CalendarStore` are `WritableListStore`s: `state`, `changes`, `handle` and `WireStore` (`{"CalendarEvent": events, "Calendar": calendars}`, capability `urn:pimpinela:events`) work with them.

## Files

Each file is the one of `events/js` with the name in snake case (`EventStore.js` is `event_store.py`), and does the same.

| file | what it is |
|---|---|
| `event_store.py` | the `CalendarEvent` store: `get` with occurrence ids and `utcStart`/`utcEnd`, `query` with `expandRecurrences` and `timeZone` (which only reads LocalDateTime bounds), `set` with validation and the fields the store sets |
| `calendar_store.py`, `calendar.py` | the `Calendar` store and what a calendar has to be; `Calendar/set` `destroy` with `calendarHasEvent` and `onDestroyRemoveEvents` |
| `calendar_event.py` | the validation of an event (the type of each property as a table, the combinations of time, read-only fields, unknown names) and what the store sets (`uid`, `@type`, `created`, `updated`) |
| `conditions.py` | what can be asked of events and calendars, and what can be sorted by, as data |
| `stretch.py` | `after` and `before` as one condition, the window an expansion needs, and "is a recurring event in this stretch" |
| `times.py` | where an event is in time (`utcStart`, `utcEnd`) and the half-open stretch rule; `Times.span(event, fallback_zone)` reads an event with no zone in that zone, or on the clock of the device with `None` |
| `recurrence.py`, `occurrence.py` | the times of a recurring event (recurrence ids) and occurrence ids (`<id>#<recurrenceId>`) |
| `local_date_time.py`, `duration.py`, `zone.py` | wall times and instants as whole milliseconds, ISO 8601 durations (nominal days, exact time), IANA zones over `zoneinfo`; `Zone.wall_of(instant, zone)` and `Zone.instant_of(wall, zone)` also take `None`, the floating zone, which is the clock of the device, and `Zone.device()` names its zone |
| `contact_reference.py` | the `describedby` link to an entry of contacts (`urn:pim:contacts:<id>`) |

## What is supported

The same as the JavaScript side, which has it written down in its [README](../js/README.md#what-is-supported): events and their `events.` extensions, the five combinations of time, queries (`uid`, `inCalendars`, `after`,
`before`, `text`, `title`, `description`, `location`, `role`, `type`, `parent`, `source`, `place`, `participant`, with `AND`, `OR`, `NOT`; sorts `start`, `uid`, `title`, `updated`), `expandRecurrences` with the
`max_expanded_occurrences` guard (default 1000), and **every part of the `RecurrenceRule` of RFC 5545** for the Gregorian calendar: `yearly` down to `secondly`, `interval`, `count`, `until`, `byMonth`, `byWeekNo`,
`byYearDay`, `byMonthDay`, `byDay` with `nthOfPeriod`, `byHour`, `byMinute`, `bySecond`, `bySetPosition` and `firstDayOfWeek`, each expanding or limiting as the table of RFC 5545 3.3.10 says, with the examples of
RFC 5545 3.8.5.3 as tests. `recurrence.py` has the rules in its header. Refused with its name, as in JavaScript: `rscale` other than `gregorian`, `skip` other than `omit` (so a leap month, `"6L"`, too) and the parts RFC 5545
does not have; `Recurrence.check(rule)` says why.

## Where Python and JavaScript differ, on purpose

The behaviour is the same; what differs is how the language makes it natural, and where the platform is not the same.

- **Synchronous.** `get`, `query`, `set` and `changes` return their answer; there is no `await`. Arguments and answers are `dict`s with the names of the contract (`{"ids": [...]}`, `"calculateTotal"`).
- **The state is a counter in core.** The stores of core/python keep a `Journal` and the state is `"<token>:<length>"`: it is the property `store.state` (not `getState()`), changes with each thing that is created, changed
  or removed, and a store in memory does not remember changes from before it was made (`sinceState` of another run is `cannotCalculateChanges`). The state of the JavaScript store is not the same text, and nothing may depend on
  its shape (the compliance cases only compare states with each other).
- **Where the events live.** There is no `list` with `read` and `update`: a store takes its `items` (a list of events, copied in) or a `storage=` of core's port (`MemoryStorage`, `SqlStorage` for SQLite, which the compliance
  cases also run on). The `calendars` and `events` options are the stores of the other type, as in JS (a `CalendarStore`, or a `WireStore` of them).
- **core got two hooks for this.** `WritableListStore` and `SqlStore` of core/python take `prepare(item, before)` and call `check(item, before)` with the object as it was (`None` in a creation), as `core/js` has since
  the events package was written; the events stores use them to set `uid`, `created` and `updated` and to refuse a change to them.
- **No `undefined`.** A property that is not there is a key that is not in the `dict`; a JSON `null` is a value that is there (`timeZone: None` is "no zone", `title: None` is a mistake). Open bounds are `None` in a stretch
  (`{"after": None, "before": ...}`) and `-math.inf` and `math.inf` in the wall window of `Recurrence.ids(event, {"from": ..., "to": ...}, steps)`.
- **Whole numbers are `int`s.** `count`, `interval`, `priority`, `sequence`, `byDay`... are refused if they are `bool` or `float`, a `2.0` too; JavaScript cannot tell `2.0` from `2`. A client that sends JSON gets `2`.
- **Time zones are the system's, and case sensitive.** `zoneinfo` reads the database of the operating system (on Windows, install the `tzdata` package) and says `Europe/Madrid`, not `europe/madrid`, which `Intl` accepts.
  The clock of the device (`Zone.wall_of(instant, None)`, `Zone.instant_of(wall, None)`) is the C library's, so it follows `TZ` and needs `time.tzset()` after it is changed in the process; `Zone.device()` names it from `TZ`,
  `/etc/timezone` or `/etc/localtime` and is `None` when none of them is a zone the database knows. A wall time that is skipped or repeated is read as in JavaScript (the offset from before; the first of two).
- **The calendar is its own.** `LocalDateTime` counts days with its own proleptic Gregorian arithmetic (not `datetime`, which stops at the year 9999), so that a rule that is walked to its end can look at the year 10000
  and stop there; the texts of wall times are the years 0001 to 9999 as in JavaScript.
- **Names.** Snake case: `Zone.is_known`, `Zone.wall_of`, `Stretch.wall_window`, `Recurrence.is_unbounded`, `LocalDateTime.parse_utc`, `max_expanded_occurrences`; the properties and conditions of the contract keep theirs.
  `Duration.parse` gives a `NamedTuple` (`negative`, `days`, `ms`) and `Times.span` a `Span` (`start`, `end`).
- **A `source` condition that is not an object** (`{"source": "ics"}`) is `invalidArguments`; the JavaScript one finds nothing. A `ref` is compared as the text JavaScript's `String()` gives.
- **Cases file.** `tests/data.py` reads `../spec/compliance/cases.json`, or the file in `EVENTS_CASES` (as in JS); core's `ROSETTA_CASES` is not looked at there.

## Not ported

Nothing of `events/js` is left out; the rest of the package list is as in JavaScript, with its open questions and its "Not done here" (rules in other calendars, deletion policy of groups, sharing, placing
floating events). What is not in this folder is not in Python at all: the `ics` plugin ([`../plugins/ics`](../plugins/ics/)) is JavaScript only, and so are `EventIcs` and the other plugins that will come. The
`StoreQuery.ids` helper of core/js has no counterpart: `CalendarStore` asks the events store with `query` and reads `ids`.

## Install

A Python package (`pyproject.toml`) that needs `pimpinela-core` (`core/python`): install that first. With the repository alongside and without network, `pip install /path/to/pimpinela/core/python /path/to/pimpinela/events/python`
(or `-e`, and `--no-build-isolation` without network access). Python >= 3.10.

## Tests

    python3 -m pip install pytest
    python3 -m pytest                         # from this folder, python/

`tests/__init__.py` (the only place that does it) adds `../../core/python` to `sys.path`, so `pimpinela_core` does not need to be installed. `tests/test_compliance.py` runs every case of
[`../spec/compliance/cases.json`](../spec/compliance/cases.json) against `EventStore` and `CalendarStore`: directly, over SQLite, through `handle` and `WireStore` (JSON in and out), with a store that ignores client ids,
with one that has no recurrence (the 7 cases that need it are skipped and counted) and a read-only one. The other tests are the unit tests of the parts, ported from those of `events/js`: time and zones, `Times`,
validation, the stretch, `Recurrence` with the examples of RFC 5545 3.8.5.3 and the stores. The tests of a guard that walks 100000 periods (`tooManyOccurrences`) take about a second each.
