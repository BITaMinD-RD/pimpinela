# pimpinela-events (JavaScript)

The JavaScript side of Pimpinela events: a store of **calendars and JSCalendar events** (RFC 8984) that fulfils the contract in [`../spec/`](../spec/) ([`MODEL.md`](../spec/MODEL.md),
[`WIRE.md`](../spec/WIRE.md)) and passes its 22 compliance cases. It is built on `pimpinela-core` (`core/js`: `ListStore`, `Filter`, `Patch`, `Journal`, `Wire`, `WireStore`, the case reader
`Compliance`), the same way [`contacts`](../../contacts/js/contacts/) is: this package brings the tables of conditions and sorts, the validation and what is specific to time, and core
brings the four verbs. No DOM, no network, no dependency but `pimpinela-core`. The time zone database is the platform's (`Intl`).

```js
import { ListStore } from 'pimpinela-core/ListStore.js';
import { EventStore } from 'pimpinela-events/EventStore.js';
import { CalendarStore } from 'pimpinela-events/CalendarStore.js';

const calendars = new CalendarStore({ list: ListStore.memory([{ id: 'cal', name: 'Personal', timeZone: 'Europe/Madrid' }]) });
const events = new EventStore({ list: ListStore.memory([]), calendars });          // or a list over a file: { read, update }
await events.set({ create: { a: { title: 'Swimming', start: '2026-11-30T18:00:00', timeZone: 'Europe/Madrid', duration: 'PT1H',
  recurrenceRules: [{ frequency: 'weekly', count: 5 }], calendarIds: { cal: true } } } });
await events.query({ filter: { after: '2026-12-01T00:00:00Z', before: '2026-12-15T00:00:00Z' }, expandRecurrences: true });
// { ids: ['<id>#2026-12-07T18:00:00', '<id>#2026-12-14T18:00:00'], ... }
await events.get({ ids: ['<id>#2026-12-07T18:00:00'], properties: ['title', 'start', 'utcStart'] });
```

`EventStore` and `CalendarStore` are `ListStore`s: `getState`, `changes`, `StoreQuery`, `StoreWrite` and `Wire.handle` (`{CalendarEvent: events, Calendar: calendars}`, capability `urn:pimpinela:events`) work with them.

## Files

| file | what it is |
|---|---|
| `EventStore.js` | the `CalendarEvent` store: `get` with occurrence ids and `utcStart`/`utcEnd`, `query` with `expandRecurrences` and `timeZone` (which only reads LocalDateTime bounds), `set` with validation and the fields the store sets |
| `CalendarStore.js`, `Calendar.js` | the `Calendar` store and what a calendar has to be; `Calendar/set` `destroy` with `calendarHasEvent` and `onDestroyRemoveEvents` |
| `CalendarEvent.js` | the validation of an event (the type of each property as a table, the combinations of time, read-only fields, unknown names) and what the store sets (`uid`, `@type`, `created`, `updated`) |
| `Conditions.js` | what can be asked of events and calendars, and what can be sorted by, as data |
| `Stretch.js` | `after` and `before` as one condition, the window an expansion needs, and "is a recurring event in this stretch" |
| `Times.js` | where an event is in time (`utcStart`, `utcEnd`) and the half-open stretch rule; `Times.span(event, fallbackZone)` reads an event with no zone in that zone, or on the clock of the device with `null` |
| `Recurrence.js`, `Occurrence.js` | the times of a recurring event (recurrence ids) and occurrence ids (`<id>#<recurrenceId>`) |
| `LocalDateTime.js`, `Duration.js`, `Zone.js` | wall times and instants as numbers, ISO 8601 durations (nominal days, exact time), IANA zones over `Intl`; `Zone.wallOf(instant, zone)` and `Zone.instantOf(wall, zone)` also take `null`, the floating zone, which is the clock of the device, and `Zone.device()` names its zone |
| `ContactReference.js` | the `describedby` link to an entry of contacts (`urn:pim:contacts:<id>`) |

## What is supported

**Events.** Every property of RFC 8984's `Event` is validated for its type and stored as it comes, and so are the `events.` extensions of the spec (`events.end`, `role`, `route`, `sources`,
`pinned`) and any name with a dot of another owner. Not interpreted but kept: alerts, links, participants, localizations. `Task` and `Group` are refused. `calendarIds` has to name existing calendars
when the store was given the calendars. Errors of a `set` are `invalidProperties` with the names, in the order of MODEL 3.3.

**Time** (MODEL 2.3). The five combinations of `start`, `duration` and `events.end`; `utcStart` and `utcEnd` are worked out when an event is read and never stored; a floating event
(a duration alone) has neither and is in no stretch. Days and weeks of a `duration` are nominal and hours exact across a clock change. A time that does not exist (skipped by the clock) uses the
offset from before the change, and one that happens twice is the first. An event with no zone (`timeZone: null`, all day) is always read in the zone of its calendar (the first by id if it is in several), and in UTC if that calendar has none; `get` and `query` agree on it.

**Queries.** Conditions: `uid` (the uid or the id), `inCalendars`, `after`, `before`, `text`, `title`, `description`, `location`, `role`, `type`, `parent`, `source`, `place`, `participant`, with `AND`,
`OR`, `NOT`. Sorts: `start` (floating events last in both directions; an occurrence by its own time), `uid`, `title`, `updated`. An unknown condition is `unsupportedFilter`, an unknown sort
`unsupportedSort`. `after` and `before` of one condition are one stretch `[after, before)`: a recurring event that is not expanded is in it if one of its times is. `expandRecurrences: true` needs
both `after` and `before` in the filter itself or in an `AND` of it (else `invalidArguments`). More than `maxExpandedOccurrences` (option, default 1000) occurrences inside the stretch is
`tooManyOccurrences`. `canCalculateChanges` is always false.

**Recurrence** (`Recurrence.js`). Only this subset of the `RecurrenceRule` of RFC 8984 is understood:

- `frequency`: `daily`, `weekly`, `monthly`, `yearly`; `interval`; `count` (the start is the first and counts, and so do the excluded times); `until` (a LocalDateTime, included); not `count` and `until` together;
- `byDay` (`{day, nthOfPeriod?}`), `byMonthDay` (negative too), `byMonth`: in `daily` they only let days through, in `weekly` `byDay` gives the days of the week, in `monthly` and `yearly` they give the
  days of the month (both: the days that are in both; none: the day of the start; a day a month does not have is skipped). `nthOfPeriod` only in `monthly`, and in `yearly` with `byMonth`;
- `firstDayOfWeek` in `weekly`; `rscale` only `gregorian`; `skip` only `omit`;
- `excludedRecurrenceRules` with the same subset, and `recurrenceOverrides`: `{"excluded": true}` takes a time out, a patch changes that occurrence (`start`, `title`, any path), a key the rules do not give adds a time.

Everything else (`hourly`, `minutely`, `secondly`, `byYearDay`, `byWeekNo`, `bySetPosition`, `byHour`, `byMinute`, `bySecond`, `byMonth` with a leap month, other calendars) is **refused**: `set` answers
`invalidProperties` on `recurrenceRules` (or `excludedRecurrenceRules`), `Recurrence.check(rule)` says why in words, and an event that already has such a rule (loaded as it was) makes a query that has to go through it fail with
`unsupportedFilter` and the reason. Times are generated as wall times in the zone of the event, so the hour does not move when the clock does. A rule with no `count` and no `until` is only gone through inside the
stretch; if there is none to bound it, or the window needs more than 100000 periods, it is `tooManyOccurrences`.

**Not done here.** Recurrence rules with `bySetPosition`, `byHour`, `byMinute`, `bySecond`, `byYearDay`, `byWeekNo` and `hourly` or shorter frequencies (an event with one is refused; the ics plugin keeps the text in `ics.rrule` and the event does not repeat in the store; supporting them, or a way for a caller to learn that a rule was not understood, is not decided), deletion policy of groups (`relatedTo` members), `Calendar` sharing, the `ics` and `caldav` plugins, placing floating events from their relations (MODEL 9.15), any validation of what is inside
`relatedTo`, `alerts`, `participants` or `locations` beyond being maps of objects. The Python side does not exist yet.

## Tests

    npm install --offline                      # at the root of the repository, once, to link pimpinela-core
    npm test --workspace events/js             # or `npm test` at the root, which runs core, contacts and events
    cd events/js && node --test test/*.test.js

`test/Compliance.test.js` runs every case of [`../spec/compliance/cases.json`](../spec/compliance/cases.json) (or the file in `EVENTS_CASES`) against `EventStore` and `CalendarStore`, directly and through
`Wire` and `WireStore`; the other tests are of the parts (time, zones, recurrence, validation, stretch, the stores).

## Open questions

Two questions were decided by the author (1 and 2); the others are where the spec or a case could be read two ways, with what was chosen, always the reading closest to MODEL section 9 and the cases:

1. **Decided, no longer open: `calendarIds` is required** on create (MODEL 2.2): without it, or empty, the create is `invalidProperties` on `calendarIds`, and a patch that would leave it empty is refused whole. When the store knows the calendars they must exist.
2. **Decided, no longer open: two zones.** A zoneless event is always read in the zone of its calendar (the first by id if it is in several), and in `UTC` if that has none; the `timeZone` of a query only reads its `after` and `before` when they have no `Z`. The compliance
   cases have no calendars next to the events, so the case about it shows only the second half (the bounds); the calendar zone is tested in `test/EventStore.test.js`.
3. **`maxExpandedOccurrences` counts occurrences that are in the stretch of every recurring event, before the other conditions are applied** (a `limit` does not lower it), and an `expandRecurrences` query whose
   `after` and `before` are only inside an `OR` or a `NOT` is `invalidArguments`: the window must be the answer's.
4. **A recurrence needs a start also for `excludedRecurrenceRules` and `recurrenceOverrides`** (MODEL 2.5 only names `recurrenceRules`): an event with a non-empty one and no `start` is refused with that property.
5. **A recurring event that is not expanded and has several times is sorted by its first one**; `after` with no `before` over a rule that never ends is always true.
6. **`utcStart` and `utcEnd` appear in `get` without `properties`** (the case that reads `dentist` whole expects them) and are never stored; sending them is `invalidProperties`, as is changing `created`, `updated`, `recurrenceId`, `recurrenceIdTimeZone` or `baseEventId`.
7. **`recurrenceIdTimeZone`** is on an occurrence only when the event has a zone; one with `timeZone: null` has none.
8. **core got two hooks** for this (`ListStore` `prepare`, and `check(object, before)`), because nothing there let a store set `uid`, `created` and `updated` or refuse a change to them. They are in JavaScript only; `core/python` does not have them yet.
