# iCalendar (.ics) plugin

A plugin that **brings events in from outside** (and takes them out): it writes JSCalendar events (`pimpinela-events`, RFC 8984) as an iCalendar file (RFC 5545, with RFC 7986, 9073, 9074 and 9253 where used)
and reads a file back into events. The mapping is the one of [`ROSETTA.md`](../../spec/ROSETTA.md) section 5. It has **no dependencies** besides the two workspace packages, `pimpinela-events` (the
event model, the recurrence rules, the time zones) and `pimpinela-core` (`Patch`), and it needs no network. All in [`js/`](js/):

| file | does |
|---|---|
| `Ics.js` | iCalendar text as plain components (name, properties with parameters, sub-components) and back: folding at 75 octets, escaping, RFC 6868 parameter values, CRLF. Knows nothing of events |
| `IcsTime.js` | `DTSTART` and friends: a wall time and a zone as `TZID`, `Z`, floating or `VALUE=DATE`; zones of a `TZID`; the end of a start and a duration and the duration between a start and an end |
| `RRule.js` | a `RecurrenceRule` as the value of an `RRULE` and back, for the rules `pimpinela-events` understands |
| `Relations.js` | `relatedTo` as `RELATED-TO`, with the four temporal types of RFC 9253 as a table |
| `Alerts.js`, `Locations.js`, `Participants.js`, `Links.js` | `alerts`, `locations` and `virtualLocations`, `participants`, `links` |
| `Groups.js` | a group written as one event |
| `EventIcs.js` | the bridge: `EventIcs.file(events, options)` and `EventIcs.read(text)` |

## How to use it

    import { EventIcs } from 'pimpinela-events-ics/EventIcs.js';

    const { text, leftOut, invalid, collapsed } = EventIcs.file(events, { calendar, resolve, groupsAsOne: true });
    const { events, calendar, skipped } = EventIcs.read(text);

**Write.** `events` are JSCalendar events as stored. Options: `calendar` (a `Calendar`: its `name`, `description`, `color` and `timeZone` go in the header), `resolve`, `groupsAsOne`, `prodId`, `now`
(the `DTSTAMP` of an event that has no `updated` or `created`, a UTCDateTime text or a `Date`; the clock by default, so give it for a file that has to be the same twice). The answer is the text and a report:

- `leftOut`: the ids of the events with no `start` (a floating event, one anchored on `events.end`): not valid iCalendar, and **a start is never invented** (MODEL 2.3, 9.4). The application places them
  with its rules before exporting if it wants them in.
- `invalid`: the ids of events that have a start, a zone or a duration that cannot be read; not written.
- `collapsed`: the uids of the groups written as one event (below).

`resolve(entryId)` is optional: it turns the reference to a contact (MODEL 2.7) of a location or a participant into what the entry says now, `{name, geo: {lat, lon}, email, kind}` (`kind` is a
JSCalendar `Participant` kind), for `LOCATION`, `GEO` and `ATTENDEE`. What it gives wins over the copy in the event; without it, or when it gives nothing, the copy is written.

**Read.** `events` come with `uid`, `events.sources` `[{provider: "ics", ref: UID}]` and everything the file says that the model has a place for; what it has not is kept in `ics.` extensions (below).
They pass `CalendarEvent.check` **except `calendarIds`**, which belongs to the store they are going into: the caller sets it (and the store sets `id`, `created` and `updated`; that is why `CREATED` and
`LAST-MODIFIED` are not read into the event). `calendar` is what the header says (`name`, `description`, `color`, `timeZone`), or null. `skipped` is the `UID` (or `#<place>`) of what was not read for
having no time at all. A file that is not iCalendar (no `VCALENDAR`, `BEGIN` and `END` that do not match) is an `Error`.

## Decisions

- **VTIMEZONE: not written.** A time with a zone is `DTSTART;TZID=Europe/Madrid:20261213T161500`, with the IANA name and **no `VTIMEZONE` block**, as many producers do. RFC 5545 asks for the block, but
  the IANA name is understood by Apple, Google, Outlook (which also read its own names) and every library, and writing the rules of the zone needs a zone database that the package does not ship
  (it uses the platform's, through `Intl`). Reading: the `TZID` is looked up as the platform's name, without a prefix like `/mozilla.org/20050126_1/` if it has one, as the `X-LIC-LOCATION` of its
  `VTIMEZONE`, and in a short table of Outlook names (`W. Europe Standard Time` is read as `Europe/Berlin`: the same rules, not the same name). A `TZID` that is none of those is read as **floating**
  (`timeZone: null`) with the name in `ics.tzid`: the wall time is right and the zone is not known. The rules of a custom `VTIMEZONE` are not interpreted nor kept in `timeZones` (see the open questions).
- **DTEND, not DURATION.** `duration` is written as `DTEND`, which every application reads (DURATION is valid but some ignore it). A start with **no duration has no `DTEND`** (MODEL 2.3); `PT0S` is a
  `DTEND` equal to the start. Days are nominal and the rest exact, as JSCalendar says: `P1D` from 09:00 is the next day at 09:00 even if it has 23 hours, `PT7H` is seven hours. Reading a `DTEND` gives
  the whole days of the wall first and then the exact rest (`P1DT2H`), so a duration comes back **normalized** (`PT90M` as `PT1H30M`, `P1W` as `P7D`). A `DURATION` in a file is kept as it is written.
- **UTC.** A UTC time is a `Z` in the file and, in JSCalendar, `start` with `timeZone: "Etc/UTC"` (RFC 8984); both `Etc/UTC` and `UTC` are written as `Z`, and a `Z` is always read as `Etc/UTC`. A time with
  no zone and no `Z` is floating: `timeZone: null`.
- **All day.** `showWithoutTime` is `VALUE=DATE`, whatever the zone (it is lost), and `DTEND` is the day after the last one (exclusive); a part of a day counts as one more. An all-day event with no
  duration has no `DTEND`, which iCalendar reads as one day, so it comes back with `P1D`.
- **Groups as one event** (`groupsAsOne: true`, ROSETTA 5). A group is the events that are `relatedTo` a uid with `parent`. When every member has a start, the group is **one `VEVENT`** with the uid of the
  group, from the earliest start to the latest end of its members, in the zone of the one that starts first (all day if all are). If the group event is in the list it gives the title, description,
  status and relations (its own time is ignored, MODEL 2.6); if not, the event has the title of the member with the role `core`, else of the first, and **no role** (a header made up by the writer is not a stored event, and `X-PIM-ROLE:group` would be noise in Google or Apple; a header that is in the list keeps its own role). The members are not
  written, so the relations between them do not go out. **A group with a member that has no start is not written as one**: ROSETTA says that member is listed as left out, so the member is in
  `leftOut` and the others go as events of their own. One level: a group with a member that is itself a parent is not collapsed. `groupsAsOne` can also be a function `(uid, members) => boolean` that chooses which groups: one it says no to is written as its members are, one by one, each with its `RELATED-TO;RELTYPE=PARENT` (the sessions of a race weekend, which have their own time, are not one event).
- **Relations** (`Relations.js`, RFC 9253 as MODEL 2.6 decided). Each key reads from the event that carries it to the one it points to.

  | key on the event | written as | on |
  |---|---|---|
  | `parent`, `child`, `first`, `next`, any other | `RELATED-TO;RELTYPE=PARENT` (the key in capitals) | the event that carries it |
  | `finishtostart` (the one that carries it goes before) | `RELATED-TO;RELTYPE=FINISHTOSTART;GAP=<events.gap>:<uid pointed to>` | the event that carries it |
  | `starttofinish` (it goes after: shower, trip back) | `RELATED-TO;RELTYPE=FINISHTOSTART;GAP=...;X-PIM-KEY=starttofinish:<uid of the carrier>` | **the event it points to**, and only if that one is in the file |
  | `starttostart`, `finishtofinish` | `RELTYPE=STARTTOSTART` / `FINISHTOFINISH`, they are their own mirror | the event that carries it |

  `GAP` is left out when it is `PT0S` (so `events.gap: "PT0S"` is not read back; it means the same). Reading puts a line with `X-PIM-KEY` on the event it points to, with that key, and every other line
  as it is on the event that carries it (so a Gantt file from another application reads as written). The table is `Relations.TEMPORAL`: adding a type is a line of data.
- **Overrides.** `recurrenceOverrides` with `excluded` are one `EXDATE`; a key that the rules do not give is an `RDATE` (the rules are asked, not guessed); a patch is a `VEVENT` with the same `UID` and a
  `RECURRENCE-ID`, written as the event at that time with the patch made. Reading folds those `VEVENT`s into the overrides of their master, the patch being what differs property by property
  (`STATUS:CANCELLED` is `excluded`); a time given in UTC or as a date is read in the zone of the master. A change whose master is not in the file is an event of its own with `ics.recurrence-id`.

## The mapping

| JSCalendar | iCalendar | notes |
|---|---|---|
| `uid` (else `id`) | `UID` | `events.sources` on reading: `{provider: "ics", ref: UID}`; not written |
| `title`, `description` | `SUMMARY`, `DESCRIPTION` | `descriptionContentType` is lost |
| `start`, `timeZone`, `showWithoutTime`, `duration` | `DTSTART`, `DTEND` | see the decisions |
| `recurrenceRules` | `RRULE` | every part of RFC 5545 3.3.10 for the Gregorian calendar (`FREQ` from `SECONDLY` to `YEARLY`, `BYMONTH`, `BYWEEKNO`, `BYYEARDAY`, `BYMONTHDAY`, `BYDAY`, `BYHOUR`, `BYMINUTE`, `BYSECOND`, `BYSETPOS`, `WKST`), as `pimpinela-events` expands them (README of events/js); `UNTIL` as iCalendar wants it for the kind of `DTSTART` |
| `excludedRecurrenceRules` | `EXRULE` | obsolete in RFC 5545 but read and written |
| `recurrenceOverrides` | `EXDATE`, `RDATE`, `VEVENT` with `RECURRENCE-ID` | |
| `status` | `STATUS` | `confirmed`, `tentative`, `cancelled` |
| `privacy` | `CLASS` | `secret` is `CONFIDENTIAL` |
| `freeBusyStatus` | `TRANSP` | `free` is `TRANSPARENT`, `busy` is `OPAQUE` |
| `priority`, `sequence` | `PRIORITY`, `SEQUENCE` | |
| `keywords` | `CATEGORIES` | |
| `color` | `COLOR` | RFC 7986 |
| `created`, `updated` | `CREATED`, `LAST-MODIFIED` | written; not read into the event (`ics.created`, `ics.last-modified`). `DTSTAMP` is `updated`, else `created`, else `now` |
| `locations` | `LOCATION` and `GEO` of the first | `X-PIM-CONTACT` carries the id of the entry of contacts; `resolve` gives the current name and coordinates |
| `virtualLocations` | `CONFERENCE` | `uri`, `name` as `LABEL`, `features` as `FEATURE` |
| `participants` | `ORGANIZER` (`owner`), `ATTENDEE` | `CN`, `CUTYPE`, `ROLE`, `PARTSTAT`, `RSVP`, `X-PIM-CONTACT`; `resolve` gives name, email and kind |
| `links` | `URL` (the `alternate` one), `ATTACH` | `contentType` as `FMTTYPE` |
| `alerts` | `VALARM` | `UID` keeps the id; `OffsetTrigger` and `AbsoluteTrigger`, `RELATED=END`, `display` and `email`, `ACKNOWLEDGED` |
| `relatedTo` | `RELATED-TO` | above |
| `events.role` | `X-PIM-ROLE` | plain text |
| `events.type` | `X-PIM-TYPE` | plain text, a schema.org type name |
| `events.route` | `X-PIM-ROUTE` | JSON text (the places with their references, not resolved) |
| `events.end`, no `start` | nothing | `leftOut` |
| `ics.<name>` extensions | the property `<NAME>` | what `read` could not map: `X-` properties, `COMMENT`, `RESOURCES`, `IMAGE`... kept as the text of the file (a list if repeated) and written back; the ones the plugin writes itself are never written from an extension |

## What is lost

Going out: the locations after the first; `locale`, `localizations`, `prodId`, `method`, `replyTo`, `sentBy`, `useDefaultAlerts`, `timeZones`, `categories` (the URI map), `descriptionContentType`; the
`rel` of an attachment link, its `title` and the ids of locations, participants and links; `events.pinned`, `events.sources` of other providers and the extensions of other owners (`calendar.*`);
the relations of members written as a group; the zone of an all-day event; fractions of a second; what an `events.gap` of `PT0S` said apart from being absent.
Coming in: the parameters of properties it does not map (`ics.` keeps the value only), the `VTIMEZONE` blocks, `SEQUENCE` of the changes, `AUDIO` and `PROCEDURE` alarms as such (read as `display`), `ATTACH`
as binary, `RDATE` as periods (their start is read), `EXRULE` that is not understood, `WKST` where it means nothing (outside a weekly rule and one with `BYWEEKNO`), `STRUCTURED-LOCATION`, `VLOCATION`, `VTODO`, `VJOURNAL` and `VFREEBUSY`.
Rules `pimpinela-events` does not understand (`RSCALE` other than `GREGORIAN`, `SKIP`, a leap month such as `BYMONTH=6L`, a part RFC 5545 does not have) are not lost: the text of the `RRULE` goes to `ics.rrule` and is written back, but the event does not repeat in the store.

## Tests

    npm install                                   # once, at the root
    npm test --workspace events/plugins/ics       # or: node --test js/test/*.test.js, here

The root `npm test` runs it after core, contacts and events. Nothing needs the network.

## Open questions

The places where the spec could be read two ways, with what was chosen:

1. **A group with a member nobody placed.** The task and MODEL 2.3 say the member is "listed as left out" and ROSETTA 5 says "lists that member as left out"; MODEL 2.3 also says a group is written as one event "once
   they are all placed". Chosen: the group is not collapsed, the unplaced member is in `leftOut` and the placed members are written one by one, so nothing is invented about where the group ends. The other
   reading (the envelope of the placed members only) is a line in `Groups.js`.
2. **`ics.rrule`, not `events.ics.rrule`.** ROSETTA 5 named the second, which a store refuses (`events.` names are the package's; MODEL 2.4). Fixed in ROSETTA; every unmapped property is `ics.<name>`.
3. **`events.role` as plain text, not JSON.** ROSETTA says "JSON in a text value" for both `X-PIM-ROLE` and `X-PIM-ROUTE`. A role is a string and a JSON string would be quoted for nothing; reading accepts
   both (a value that is valid JSON is parsed). Say if the role should be written as JSON.
4. **Custom `VTIMEZONE`.** MODEL 2.3 and 9.10 say a custom `VTIMEZONE` of an imported file is kept in the event's `timeZones`; but a `timeZone` must be a zone the platform knows (`CalendarEvent.check`), so an event
   in a zone only the file describes cannot say so. Chosen: floating plus `ics.tzid`. Writing a `VTIMEZONE` (from `Intl`, or from `timeZones`) is not done.
5. **RFC 9253 `STARTTOFINISH` itself.** The key `starttofinish` of MODEL 2.6 is "my start is tied to that one's finish", read from the carrier, and is written as the mirror `FINISHTOSTART`. RFC 9253 defines a
   `STARTTOFINISH` of its own (on the predecessor) whose direction is the other one. A `STARTTOFINISH` line from another application is read as the key `starttofinish` on its carrier, which on export
   goes out as `FINISHTOSTART` on the other event: the same two events and the opposite order. Needs a decision when a real file with it turns up. `X-PIM-KEY` is also this plugin's own mark; the
   alternative would be to guess which of two events was "placed" from their roles.
6. **Several locations.** Only the first is `LOCATION` and `GEO`. RFC 9073 `VLOCATION` would hold the rest and is not written.
7. **Durations come back normalized**, and the nominal/exact split is lost for a duration like `PT24H` across a clock change (it is read as `P1D` if the wall hour is the same).
8. **`resolve` and `kind`.** `kind` is a JSCalendar participant kind (`individual`, `group`, `location`, `resource`); a Team is `group`, a Site `location`. The application maps its entries.
9. **Outlook zone names** are an approximation by rules in force (`Romance Standard Time` is `Europe/Paris`, also Madrid's rules). The table is `IcsTime.ALIASES`.
10. **Patches of an override** are written whole as an event and read as a difference property by property, so a patch with paths (`locations/l1/name`) comes back as the whole `locations`: same event,
    other spelling. A patch that sets a property to what the master has comes back without it.
