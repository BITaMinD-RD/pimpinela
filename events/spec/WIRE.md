# Events: the wire, only what is specific

DRAFT. Everything about the envelope is `core`'s and is not repeated: the single `POST`, `{using, methodCalls}` and `{methodResponses}`, the `callId`, the errors
of a call and of the request (`unknownMethod`, `invalidArguments`, `forbidden`, `stateMismatch`, `unsupportedFilter`, `unsupportedSort`, `anchorNotFound`, `cannotCalculateChanges`,
the 400 problem details), `guard`, the limits on purpose (no result references, no `accountId`, no `queryChanges`, no `createdIds`), states as opaque strings, and "passwords do not pass
through here". What each verb means is [`MODEL.md`](MODEL.md), section 3.

## What the application sets (as in contacts)

The address, the authentication, the capability name in `using` (provisional: `urn:pimpinela:events`, to be fixed with `core` for both packages; the application declares the one it accepts) and the type names. By default the
types are the JMAP Calendars ones, `Calendar` and `CalendarEvent`, so a call is named `CalendarEvent/query`; an application may serve them under other names.

## Types and calls

`Calendar/get`, `/query`, `/set`, `/changes` and the same four for `CalendarEvent`. Nothing else: no `/copy`, `/parse`, `queryChanges`, notifications.

### `CalendarEvent/query`

```json
["CalendarEvent/query", {
  "filter": {"inCalendars": ["cal-personal"], "after": "2026-12-06T23:00:00Z", "before": "2026-12-22T23:00:00Z"},
  "sort": [{"property": "start", "isAscending": true}],
  "expandRecurrences": true,
  "timeZone": "Europe/Madrid",
  "limit": 50, "calculateTotal": true
}, "c1"]
```
```json
["CalendarEvent/query", {"queryState": "<state>", "canCalculateChanges": false, "position": 0,
  "ids": ["swim#2026-12-07T18:00:00", "trip", "swim#2026-12-21T18:00:00"], "total": 3}, "c1"]
```

- `after` and `before` are UTCDateTime (`...Z`), or LocalDateTime (no `Z`), which is read in `timeZone` (default `UTC`). `timeZone` is only that: zoneless and all-day events are read in the zone of their calendar (`UTC` if it has none), the same in `get` and in `query` (MODEL 2.3).
- With `expandRecurrences: true` the ids of recurring events are **occurrence ids**, `<id>#<recurrenceId>`; `total` counts what is in `ids`. `sort` by `start` orders occurrences by their own time.
- `limit` counts ids returned, occurrences included. `expandRecurrences: true` without both `after` and `before` answers `["error", {"type": "invalidArguments"}]`. A query that would expand more than `maxExpandedOccurrences` (default 1000 per query) answers `["error", {"type": "tooManyOccurrences"}]` (MODEL 9.11).

### `CalendarEvent/get`

```json
["CalendarEvent/get", {"ids": ["swim#2026-12-21T18:00:00", "swim#2026-12-14T18:00:00"], "properties": ["title", "start", "recurrenceId"]}, "c2"]
```
```json
["CalendarEvent/get", {"state": "<state>", "list": [{"id": "swim#2026-12-21T18:00:00", "title": "Swimming", "start": "2026-12-21T19:00:00", "recurrenceId": "2026-12-21T18:00:00"}],
  "notFound": ["swim#2026-12-14T18:00:00"]}, "c2"]
```

`id` is always present. The properties a client may ask for are those of JSCalendar's `Event`, JMAP Calendars' (`calendarIds`, `utcStart`, `utcEnd`) and the `events.` names; properties are
top-level names (`events.route`, not a path).

### `CalendarEvent/set`

```json
["CalendarEvent/set", {
  "ifInState": "<state>",
  "create": {"k1": {"@type": "Event", "title": "Checkup", "start": "2026-12-30T09:00:00", "timeZone": "Europe/Madrid", "duration": "PT30M", "calendarIds": {"cal-personal": true}}},
  "update": {"swim": {"recurrenceOverrides/2026-12-28T18:00:00": {"excluded": true}}},
  "destroy": ["xmas"]
}, "c1"]
```

- `create`, `update` (a PatchObject whose paths run over the JSCalendar object, including `recurrenceOverrides/<recurrenceId>`, `participants/<id>/name`, `events.route/0`... a
  key with a dot in its name is one segment) and `destroy`, with the answers and errors of core: `created`, `updated`, `destroyed`, `notCreated`, `notUpdated`, `notDestroyed`.
- `invalidProperties` names the properties: `{"type": "invalidProperties", "properties": ["events.end"]}`. For a path of a patch, the property is the top-level name that holds it.
- Specific types of a failed object: `invalidProperties` (a bad value, a bad combination of times (MODEL 2.3), a read-only property, an unknown property, a `recurrenceRules` with no `start`, an
  unknown calendar in `calendarIds`, a `#` in a given `id`, an `events.route` of one place), `notFound`, `willDestroy`, `forbidden`. An occurrence id in `update` or `destroy` is `notFound`.

### `Calendar/set`

`onDestroyRemoveEvents: true` is accepted; a calendar that has events and no `onDestroyRemoveEvents` comes back in `notDestroyed` with `{"type": "calendarHasEvent"}`.

### `changes`

As core: `created`, `updated`, `destroyed` are ids of **events** and calendars, never occurrence ids; a change inside `recurrenceOverrides` is an `updated` of the event.

## Calendars and contacts in one request

`using` may name both capabilities and one request may mix `CalendarEvent/...` and `entries/...` calls: they run in order, with no transaction between them and **no result
references**, so the client resolves a contact reference (MODEL 2.7) with a second call: `["entries/get", {"ids": ["depot"]}]`.

## Limits specific to events

- `maxExpandedOccurrences`: how many occurrences one `query` may expand, default 1000; more is `tooManyOccurrences` (MODEL 9.11);
- `expandRecurrences: true` needs `after` and `before` both present, else `invalidArguments`; a rule with no `count` and no `until` is expanded only inside that stretch.
