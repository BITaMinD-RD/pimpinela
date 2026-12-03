# events (Pimpinela)

DRAFT. The events package of Pimpinela ("Portable Interchange for Names, Events, Locations and Agendas"). Pimpinela is one repository with three packages:

| package | what it is |
|---|---|
| `core` | the shared wire protocol (the JMAP envelope), errors, limits, `changes`, sign-in and the compliance-case reader |
| `contacts` | people, organizations, teams, sites (today `pimpinela-contacts`) |
| `events` | **this one**: calendars and the events in them |

"Rosetta" is the name of the contract: the spec plus the compliance cases that any implementation, in any language, must pass.

## What events is

A contract for talking about **calendars and events** without being tied to where they are stored, with the same three parts as contacts:

- **The model**: an event is a JSCalendar `Event` (RFC 8984), stored as is. What JSCalendar cannot say (an event with no start, one anchored
  on its end, an opaque `role`, a `route`) goes in extension properties whose name has a dot (`events.role`), the way contacts does it.
- **The contract**: the verbs of JMAP Calendars, shaped like contacts: two types, `Calendar` and `CalendarEvent`, each with `get`, `query`,
  `set` and `changes` (RFC 8620). Queries between two dates give the **times** of a recurring event, not only the event.
- **The compliance cases**: questions and answers as data, in the format of contacts' `cases.json`, read by the reader in `core`.

Plus the same pieces around it: `sources` (what each provider said about an event, and its id there), references **by id** to the entries of
`contacts` (a Site, a Team, a Person) instead of copies, and a deletion policy chosen by the application.

Plugins fulfil the contract later: **ics** (iCalendar, RFC 5545; from `lib/ics` and `lib/calendar-ics` of the calendar application) and
**caldav**. An application talks to a store and does not know which one is underneath.

## What it is not

- It does not know sports. Leagues, competitions, matches, standings and the person who looks at them (`Participation`, `Agenda`) stay in
  the application; it may project a match as an event (a title, a time, a `role`, a Site) and keep the rest in its own data.
- It does not serve outward (no daemon, no public API), as in contacts: the application provides the HTTP route.
- It does not draw (no month or day views; `lib/calendar-ui` stays out) and it does not edit a form (`EventDraft` stays out).
- It does not schedule or plan: placing a floating event next to an anchored one, working out trips, is the application's.

## Files

| file | what it says |
|---|---|
| [`MODEL.md`](MODEL.md) | the model and the contract; what was decided and what waits is its last section |
| [`ROSETTA.md`](ROSETTA.md) | JSCalendar, iCalendar, schema.org `Event` and the calendar application today, field by field, and what Pimpinela stores |
| [`WIRE.md`](WIRE.md) | only what is specific to events; the rest is `core`'s |
| [`compliance/`](compliance/) | `cases.json` and how to read it |

## Implementations

Both pass the 22 cases of `compliance/cases.json` (directly and through the wire of `core`) and the model of `MODEL.md` sections 2 to 4:

| language | folder | package |
|---|---|---|
| JavaScript | [`../js`](../js/) | `pimpinela-events` (and the iCalendar plugin in [`../plugins/ics`](../plugins/ics/)) |
| Python | [`../python`](../python/) | `pimpinela-events`, module `pimpinela_events`, standard library only (`zoneinfo` for the zones) |

Their capability is `urn:pimpinela:events`. Where the two differ on purpose (the state is core's counter in Python, whole numbers are `int`s, the zone names are the system's), the README of the Python one says it.

## Rules

- Invented data only. No credentials, no providers that require an API key.
- A change to the contract is made in `spec/` and in every implementation at once; the cases are the proof that they still agree.
