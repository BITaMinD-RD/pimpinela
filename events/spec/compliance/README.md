# Contract compliance cases (events)

DRAFT. `cases.json` is data, without code: questions to a store and what it must answer. Any plugin, in any language, fulfils the events contract if a reader of
this file runs all the cases against it and they pass. The **format and the reader are `core`'s and the same as contacts'**: this page only says what is different. For the file,
the steps, `expect` (`response`, `contains`, `error`), `capture`, `$ref` and `$differs`, and the rules on ordering, `clientId` and errors of one object, read the contacts
`compliance/README.md`; nothing there is changed.

## The file

```
{ "datasets": { "calendars": [...], "events": [...] },
  "cases": [ { "name", "conditions", "optional?", "items", "steps": [...] } ] }
```

- There is no `looseRoles`: events has no memberships.
- `conditions`: `events` or `calendars`, the name of the table of filter conditions and sorts the store under test must know (MODEL 3.2). Cases for the type `CalendarEvent` use `events`,
  those for `Calendar` use `calendars`. The verbs in `steps` are run against that type.
- `items`: the objects the store starts with, in that order: a list, or the name of a set in `datasets`. **One collection per case**: a case cannot start both a calendar and its events (waits for `core`: the case format will get `items` as a map by type; MODEL 9.12).
  The events of the dataset name calendars that are not in the store when a case starts with `items: "events"`; the store under test must not refuse them there (the cases load items as they are, not through `set`).
- `optional`: as in contacts, the name of something a store may not be able to do and that the case needs. Besides `clientId`, this file adds **`recurrence`**: the store has a recurrence
  engine and a zone database, so it can answer `after`/`before` over a recurring event, `expandRecurrences`, and occurrence ids. Without it, a store answers those with `unsupportedFilter`
  or `invalidArguments`, and the cases that carry `recurrence` are skipped (they do not count as failures). The cases do not depend on `clientId`.

## The data

The datasets are invented. Time zone: `Europe/Madrid` (UTC+1 in December), so a store needs to know that zone. Dates of December 2026: the 1st is a Tuesday, the 6th, 13th and 20th are Sundays and
the 7th, 14th, 21st and 28th are Mondays.

| event | what it is for |
|---|---|
| `dentist` | a complete event with a `Location` and a `Participant` that refer to contact entries (`urn:pim:contacts:clinic`, `...:vega`) and an `events.sources` entry |
| `xmas` | all day: `showWithoutTime`, `timeZone: null`, `P2D` |
| `swim` | weekly, five times (Nov 30, Dec 7, 14, 21, 28), the 14th excluded, the 21st moved to 19:00 |
| `gameday`, `gather`, `match`, `shower` | a group with `relatedTo` (`parent` to `gameday@example.org`); `shower` is **floating** (a duration, no start) |
| `shower`, `gather` also | `relatedTo` has, beside the `parent` to the group, `finishtostart` to `match@example.org` with `events.gap: "PT0S"` on `shower` (it starts when the match finishes) and `starttofinish` to the match on `gather` (it finishes when the match starts); nothing on `match` (MODEL 2.6) |
| `trip` | anchored on its end: `events.end`, `duration`, no `start`, and an `events.route` of two places, one by reference |

## What the store makes up, and what the cases do not ask for

- **What is worked out is only asked in `get` with `properties`**: `utcStart` and `utcEnd` (MODEL 2.3) are checked on `dentist` and `trip`, and in the created event of the `set` case. `created`, `updated` and the `uid` of a
  created event are never compared to a literal: `uid` is compared to the captured `id` (`{"$ref": "id1"}`), the dates not at all.
- Ids of created events are captured with `"capture": {"id1": "created.n1.id"}` and used with `$ref`, as in contacts.
- States are captured and compared as in contacts; the state does not depend on the shape of the JSON that was stored.

## What must be respected

- Without `sort`, ids come out in the order they are stored (that of `items`); a `sort` on `start` puts events with no time (floating) last in both directions, and an event with
  occurrences expanded goes by the time of each occurrence.
- A query between two dates uses the half-open stretch `[after, before)` of MODEL 2.3: an event that ends as the stretch starts, or starts as it ends, is not in it; a floating event is never in it.
- `expandRecurrences` returns occurrence ids `<id>#<recurrenceId>` (MODEL 2.5); the recurrence id is the time **before** overrides, in the event's zone.
- A `set` that is refused for an object leaves the object as it was; the others of the same `set` go in. `properties` of `invalidProperties` is compared as a list, in the order the cases give
  (the order of MODEL 3.3 when several: `start`, `duration`, `events.end`). `description` is never compared.
- Names with a dot of other owners (`calendar.pinned`) are kept and returned as they were written, whatever they hold.

## Cases that are not written yet

Those that need a calendar and its events together (destroy a calendar that has events: `calendarHasEvent`; `onDestroyRemoveEvents`), the deletion policy of groups, `Calendar/set`, and the
references to contacts resolved against a contacts store. The first waits for `core`, whose case format will get `items` as a map by type (MODEL 9.12).

Also not written: the export of the `ics` plugin. A floating event and one anchored on its end (`shower`, `trip`) are left out of an `.ics` and a strict JSCalendar file and the
export returns the list of their ids; Pimpinela's own format keeps them (MODEL 2.3). What is left out is only what nobody has placed: a group whose members are all placed (`gameday` with `gather` and `match`) exports as one event covering them, from the earliest start to the latest end,
and a floating member nobody placed (`shower`) is listed as left out. The export is not a verb of the contract, so no case here runs it; a case belongs in the `ics` plugin's own tests.
