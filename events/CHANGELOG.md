# Changelog

## 0.2.0

- **The licence is LGPL-3.0-or-later** (`LICENSE`), with the GPL it builds on in `COPYING`: any application may use these packages, closed ones too, and
  what is changed in Pimpinela itself stays free. 0.1.x was GPL-3.0-or-later. Every package of the repository, npm and PyPI, goes to 0.2.0 together. No code changed.

## 0.1.0

The first release. The npm packages `pimpinela-events` (from `js/`) and `pimpinela-events-ics` (from `plugins/ics/`) and the PyPI package `pimpinela-events`
(from `python/`) share this version, and need `pimpinela-core` 0.1.0.

- **The contract and the model** (`spec/`): calendars and events on JSCalendar (RFC 8984) through the JMAP Calendars verbs, with the Pimpinela extensions
  (`spec/MODEL.md`), the comparison with the standards (`spec/ROSETTA.md`), the wire (`spec/WIRE.md`, capability `urn:pimpinela:events`) and the compliance
  cases (`spec/compliance/`), which both languages pass.
- **Stores**: `EventStore` and `CalendarStore`, with queries by time, calendar, text, source and kind (`events.type`, a schema.org Event subtype), and
  relations between events (RFC 9253, `relatedTo` with gaps).
- **Time**: wall times and zones through the IANA database, events with no zone, all-day events and durations.
- **Recurrence**: the whole RecurrenceRule of RFC 5545 for the Gregorian calendar, every frequency down to secondly, `bySetPosition`, `byWeekNo` and the rest,
  with overrides and exclusions; other calendars, leap months and `skip` other than `omit` are refused.
- **JavaScript** (`js/`, no dependencies besides `pimpinela-core`) and **Python** (`python/`, standard library only, synchronous).
- **The iCalendar plugin** (`plugins/ics/`, JavaScript): writes events as a `.ics` file and reads one back, with RRULE, RELATED-TO and the extensions as
  `X-PIM-` properties; a rule it does not understand is kept as text.
