# Events: the comparison with the standards and with the calendar application

DRAFT, from my own knowledge of the RFCs (RFC 8984 JSCalendar, RFC 5545 iCalendar, RFC 7986, 9073, 9074, RFC 8620 JMAP, JMAP Calendars, schema.org `Event`).
It changes no code. The model as decided is in [`MODEL.md`](MODEL.md); where they differ, `MODEL.md` wins.

Columns: **JSCalendar** (the model Pimpinela stores), **iCalendar** (`VEVENT`, what the `ics` plugin reads and writes), **schema.org** `Event`,
**main today** (the calendar application: `ScheduleEvent`, `CalendarEvent`, `EventGroup`, `EventDraft`, `lib/ics`), **Pimpinela stores**.

## 1. Fields of an event

| JSCalendar | iCalendar | schema.org | main today | Pimpinela stores |
|---|---|---|---|---|
| `@type: "Event"` | `BEGIN:VEVENT` | `@type: Event` | | `Event`; defaulted |
| `uid` | `UID` | `identifier` | `CalendarEvent.id` doubles as the uid | `uid`; `id` is the store's (JMAP); defaulted to `id` |
| (JMAP) `id`, `calendarIds` | (the file, or the CalDAV collection) | | one `events.json` file; `Schedule` has the events | `id`, `calendarIds` |
| `title` | `SUMMARY` | `name` | `name` | `title` |
| `description`, `descriptionContentType` | `DESCRIPTION` | `description` | `extra.description` of `Ics` | as is |
| `start` (LocalDateTime) + `timeZone` | `DTSTART` (+ `TZID`, or `Z`) | `startDate` | `start` (an instant, `Date`) | `start` + `timeZone` |
| `duration` (missing: `PT0S`) | `DURATION` or `DTEND - DTSTART` (missing: no length) | `duration`, `endDate` | `duration` in ms; `end` is given or worked out; start alone means "length unknown" | `duration`; **a missing one means "length unknown", not zero** (deviation from RFC 8984, MODEL 2.3); an export writes it as `PT0S` / no `DTEND` |
| (none) | `DTEND` | `endDate` | `end` | `duration`; or `events.end` when there is no `start` |
| (none: `start` is required) | (`DTSTART` is required with no `METHOD`) | `startDate` optional | start-less events: floating, anchored on end | `events.end`; a missing `start` (MODEL 2.3) |
| `showWithoutTime` | `DTSTART;VALUE=DATE` | `startDate` as a date only | `isAllDay` (worked out: whole days between local midnights) | `showWithoutTime`, stored, never inferred |
| `timeZone: null` (zoneless) | `DTSTART` with no `TZID` and no `Z` ("floating") | a date-time with no offset | local time, no zone anywhere | `timeZone: null` |
| `timeZones` (custom zones) | `VTIMEZONE` | | read from the file, dropped | as is, in the event's `timeZones` (MODEL 2.3) |
| `locations` (`Location`: `name`, `coordinates`, `links`, `relativeTo`, `timeZone`) | `LOCATION`, `GEO`, `STRUCTURED-LOCATION` (RFC 9073), `VLOCATION` | `location` (`Place`, `PostalAddress`, `VirtualLocation`), `geo` | `placeId` (an id, never a copy); `route` of one for `geo`; `location` in words only in `extra` | `locations`, by reference to a Site (MODEL 2.7) |
| `virtualLocations` | `CONFERENCE` (RFC 7986) | `VirtualLocation`, `eventAttendanceMode` | none | as is |
| (extension) | (`X-` property) | `subEvent`/route | `route`: places in order | `events.route` |
| `participants` (`Participant`: `kind`, `roles`, `participationStatus`, `sendTo`, `email`, `links`) | `ORGANIZER`, `ATTENDEE`, `PARTSTAT`, `ROLE`, `CUTYPE`, `PARTICIPANT` (RFC 9073) | `organizer`, `attendee`, `performer`, `contributor` | none on events (`Participation` of a team is the application's) | `participants`, by reference to a Person or a Team |
| `replyTo`, `sentBy`, `method`, `sequence`, `prodId` | `METHOD`, `SEQUENCE`, `PRODID`, `ORGANIZER;SENT-BY` | | `SEQUENCE` written as minutes since 1970 on export | as is, none interpreted |
| `relatedTo` | `RELATED-TO` (`RELTYPE=PARENT|CHILD|SIBLING`; RFC 9253 adds `FINISHTOSTART`, `FINISHTOFINISH`, `STARTTOFINISH`, `STARTTOSTART` with `GAP`) | `superEvent`, `subEvent` | `EventGroup`: members in time order, a group is itself an event | `relatedTo`, member to group with `parent` |
| (extension) | (`X-` property) | | `role`: `gathering`, `core`, `shower`, `trip` | `events.role` |
| `status` (`confirmed`, `tentative`, `cancelled`) | `STATUS` | `eventStatus` (`EventScheduled`, `EventCancelled`, `EventPostponed`, `EventRescheduled`, `EventMovedOnline`) | `Match.status` (not on `ScheduleEvent`); `Ics` writes `status` | `status`; the finer states stay in the application |
| `privacy` (`public`, `private`, `secret`) | `CLASS` | | none | as is |
| `freeBusyStatus` | `TRANSP` | | none | as is |
| `priority` | `PRIORITY` | | none | as is |
| `keywords`, `categories` | `CATEGORIES` | `keywords`, `about` | none | as is |
| `color` | `COLOR` (RFC 7986) | | the team colour, outside the event | as is |
| `links` (`Link`: `href`, `rel`, `contentType`, `title`) | `URL`, `ATTACH`, `IMAGE`, `SOURCE` | `url`, `image`, `sameAs` | none | as is |
| `locale`, `localizations` | `LANGUAGE` | `inLanguage` | none | as is |
| `alerts` (`Alert`: `trigger` offset or absolute, `action`) | `VALARM` (`TRIGGER`, `ACTION`) | | the first `VALARM` before start: `alarm`, minutes | `alerts` |
| `useDefaultAlerts` | | | none | as is |
| `created`, `updated` | `CREATED`, `LAST-MODIFIED`, `DTSTAMP` | `dateCreated`, `dateModified` | `LAST-MODIFIED` written on export | `created`, `updated`, server-set |
| (JMAP) `utcStart`, `utcEnd` | | | `BDate` instants | read-only, worked out |
| (extension) | | | `source` of `Match` (providers) | `events.sources` |
| (extension) | | | the pin | `events.pinned` |
| (not in an event) | | | `EventDraft` fields (`allDay`, `day`, `lastDay`, `from`, `to`, `rrule`) | not stored: it is a form |

## 2. Recurrence

| JSCalendar | iCalendar | schema.org | main today | Pimpinela stores |
|---|---|---|---|---|
| `recurrenceRules[]` (`RecurrenceRule`) | `RRULE` (text) | `eventSchedule` (`Schedule`: `repeatFrequency`, `byDay`, `byMonthDay`, `repeatCount`, `startDate`, `endDate`) | `rrule` as iCalendar text | `recurrenceRules`, structured |
| `frequency`, `interval`, `count`, `until`, `byDay`, `byMonthDay`, `byMonth`, `byYearDay`, `byWeekNo`, `byHour`, `byMinute`, `bySecond`, `bySetPosition`, `firstDayOfWeek`, `rscale`, `skip` | `FREQ`, `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY`..., `WKST`, `RSCALE`, `SKIP` | | inside the text | as is |
| `excludedRecurrenceRules[]` | `EXRULE` (obsolete) | `exceptDate` | none | as is |
| `recurrenceOverrides` with `{"excluded": true}` | `EXDATE` | `exceptDate` | `exdate` (a list of times); `EventRepository.skip` | override with `excluded: true` |
| `recurrenceOverrides` with a patch | `RECURRENCE-ID` component (a `VEVENT` with the same `UID`), `RDATE` | | `EventIcs.valuesOfFile`: a changed time becomes the time in `exdate` plus one more event with the id `uid#time` | the patch, inside the event; the application's two objects are folded into one (see 5) |
| `recurrenceOverrides` key not given by the rules | `RDATE` | | none | as is |
| `recurrenceId`, `recurrenceIdTimeZone` | `RECURRENCE-ID` | | `recurrenceId` of `Ics.parse`; `CalendarEvent.at(start)` | on an occurrence only (MODEL 2.5) |
| the expansion | libraries (ical.js) | | `EventIcs.occurrences(first, rule, from, to)`, with `EventIcs.LIMIT` | `query` with `expandRecurrences` |
| `until` in UTC/local, `count` | `UNTIL`, `COUNT` | | in the rule | as is |
| local time kept across a clock change | `DTSTART;TZID=...` | | "in local time with no zone, so its times stay at the same hour" | the same, with the event's `timeZone` |

## 3. The calendar and the verbs

| JMAP Calendars | iCalendar / CalDAV | schema.org | main today | Pimpinela |
|---|---|---|---|---|
| `Calendar` (`name`, `description`, `color`, `sortOrder`, `isVisible`, `timeZone`, `shareWith`, `myRights`) | `VCALENDAR` (`NAME`, `COLOR`, `X-WR-CALNAME`), a CalDAV collection | `Schedule` of a `Place`; none | a `Schedule` (no object): "one's own", a league, the union of a team's agendas | `Calendar`; no sharing yet |
| `CalendarEvent/get`, `/set`, `/changes` | CalDAV `GET`, `PUT`, `DELETE`, `sync-collection` | | `EventRepository.schedule()`, `add`, `update`, `remove` | the same verbs |
| `CalendarEvent/query` with `after`, `before`, `inCalendars`, `text`, `uid` | CalDAV `calendar-query` with a `time-range` | | `Schedule.between(from, to)`, `on(day)`; no text search | the same filters |
| `expandRecurrences` | `expand` in `calendar-query` | | `Schedule` `occurrences` option | `expandRecurrences`, occurrence ids |
| `CalendarEvent/copy`, `parse` | | | `EventRepository.import(list)` and `export({name})` | not in the contract: the `ics` plugin |
| `CalendarEventNotification`, `ParticipantIdentity` | iTIP (`METHOD`), scheduling | | none | not used |
| `onDestroyRemoveEvents`, `calendarHasEvent` | collection `DELETE` | | none | as JMAP |

## 4. What Pimpinela adds

| addition | why JSCalendar and JMAP have nothing for it | where |
|---|---|---|
| `events.end`, a start-less event | `start` is required; carried by Pimpinela's own format, left out of exports to other formats | MODEL 2.3 |
| a missing `duration` is "length unknown" | JSCalendar reads it as `PT0S` | MODEL 2.3 |
| `events.role` | opaque classification the application owns | MODEL 2.4 |
| `events.route` | an ordered list of two or more places an event goes through (a stay is only in `locations`) | MODEL 2.4 |
| occurrence ids, `<id>#<recurrenceId>` | `get` of one time needs an id; JMAP does not fix one (`baseEventId` and `recurrenceId` are carried too) | MODEL 2.5 |
| `events.sources` and the `source` condition | recognition across systems | MODEL 2.8 |
| `finishtostart` and the other RFC 9253 relation keys, with `events.gap` on the `Relation` | as far as this draft knows JSCalendar's registry has `first`, `next`, `child`, `parent` and not these, so they are keys of `relation` in lower case and the gap is a dotted extension; check the registry before relying on it | MODEL 2.6 |
| the `parent`, `role`, `place`, `participant` conditions | groups, role, references to contacts | MODEL 3.2 |
| `clientId` (optional) | as contacts | MODEL 3.3 |
| the deletion policy | as contacts | MODEL 4 |

## 5. iCalendar mapping rules for the `ics` plugin (draft)

- `VEVENT` with `UID`: one event; its `sources` get `{provider: "ics", ref: UID}`.
- A `VEVENT` with `RECURRENCE-ID` and the same `UID` as a recurring one: **folded into** `recurrenceOverrides` of the master. Main today keeps it as a second event `uid#time`
  and puts the time in `exdate`; that two-object form is a migration to do once, not part of the model. A `STATUS:CANCELLED` change is `{"excluded": true}`.
- `EXDATE` goes to `recurrenceOverrides` as excluded; `RDATE` as a key with `{}`; `RRULE` becomes a `RecurrenceRule` object (the text of `RRULE` only when it cannot be parsed or has something a store refuses, an `RSCALE` other than Gregorian, a `SKIP`, a leap month: kept in `ics.rrule`, an extension of the plugin: the prefix `events.` is the package's and a store refuses an `events.` name it does not know, MODEL 2.4).
- `DTEND` becomes `duration`; `DTSTART;VALUE=DATE` becomes `showWithoutTime` and the `DTEND` of an all-day event (exclusive in iCalendar) the number of days.
- Events with no `start` (floating, or anchored on `events.end`) are not valid iCalendar. They are **left out** of the `.ics` only while they still have no time nobody has worked out, and the export returns the list of the ids it left out; a
  start is never invented. The store does not place floating members; the application does, before exporting (the shower right after the match, the trip ending at the start), and gives the exporter complete events.
- A group (`relatedTo` `parent` with its members) whose members are all placed may be written as **one `VEVENT`** from the earliest start to the latest end of its members (the day of a match, from the
  gathering to the shower; a trip from leaving home to coming back), as `CalendarExport` of the calendar application does today. A group with a member nobody placed lists that member as left out. The same for an export to a strict JSCalendar file for an application that is not Pimpinela. Pimpinela's own format (the store, a backup, the wire, the move
  between Pimpinela stores) carries them all (MODEL 2.3, 9.4).
- A `start` with no `duration` is written as an instant: no `DTEND` in iCalendar, `PT0S` in strict JSCalendar (MODEL 2.3).
- Direction (RFC 9253 section 4): `RELATED-TO` with a temporal `RELTYPE` is on the predecessor and points to the successor, and the name reads from the one that carries it. A relation of MODEL 2.6 on an event that goes before (gathering, trip out: `finishtostart`) is written as it is. One on an event that goes after (shower, trip back: `starttofinish` to the one it follows) is written on the other `VEVENT` as `RELATED-TO;RELTYPE=FINISHTOSTART;GAP=...:<uid of the placed event>`, and read back onto the placed event on import. If the other event is not in the file (a group exported as one event), the relation does not go out.
- The temporal relations of MODEL 2.6 may go out as `RELATED-TO;RELTYPE=FINISHTOSTART;GAP=PT0S:<uid>`, in the direction above (RFC 9253; `GAP` from `events.gap`). Most calendar applications ignore them and are not broken by them; the times written are the absolute ones the application placed. On import they come back as `relatedTo` keys and `events.gap`.
- `events.role`, `events.route` go to `X-PIM-ROLE` and `X-PIM-ROUTE` (JSON in a text value) so that a round trip through a calendar that keeps `X-` properties loses nothing.
- A reference to a contact is resolved when writing: `LOCATION` and `GEO` from the Site's name and coordinates; `ATTENDEE;CN=...;CUTYPE=...` from the Person or Team.
- `VALARM` becomes `alerts`; the application's `alarm` (minutes) is a relative `OffsetTrigger` before start.

## 6. Where main's current model does not fit JSCalendar cleanly

1. **No time zone.** `ScheduleEvent` keeps instants (`Date`) and recurrences "in local time, no zone". JSCalendar and iCalendar say `timeZone` per event; the move has to pick
   one (the calendar's, or `null` zoneless) for every old event.
2. **All day is inferred** from the instants (`isAllDay`); JSCalendar says it with `showWithoutTime`. The migration sets it when `isAllDay` is true.
3. **Start-less events** (floating, anchored on the end) are not valid JSCalendar or iCalendar. They need `events.end` and a missing `start`; Pimpinela carries them, exports to other formats leave them out.
4. **Start alone is not zero length** in main: it means "the duration is not known". JSCalendar reads it as `PT0S`. Pimpinela keeps main's meaning (MODEL 2.3, 9.3) and writes `PT0S` only on export.
5. **`end` is stored; JSCalendar stores `duration`.** Main's days across a clock change are exact (`CalendarEvent.at`); JSCalendar's `P1D` is nominal. Equal result for the same event.
6. **The recurrence is text plus a list of times** (`rrule`, `exdate`); JSCalendar has structured rules and overrides. A change to one time is **two objects** in main (`uid#time`).
7. **`id` and `uid` are one.** JMAP and JSCalendar separate them (the id belongs to the store, the uid to the world).
8. **`EventGroup` is a computed envelope with no identity.** `relatedTo` needs a uid to point to; a group with no event of its own has a uid that points to nothing (allowed). The envelope stays the application's.
9. **`route` is inline (`lat`, `lon`, optional `id`);** here it is a list of `Location`s, by reference when it can be. Main derives a `route` of one from `placeId`; here that is a `locations` entry (MODEL 2.4).
10. **`name` is `title`; `role` and `route` are extensions.** No fit problem, a rename.
11. **"Floating"** means "no start" in the application and "no zone" in JSCalendar (`timeZone: null`). Two words in this spec, MODEL, top.
12. **`Match` is a `ScheduleEvent`** with competitors, scores and phases. A match is an event, as schema.org's `SportsEvent` is an `Event`: it becomes a JSCalendar `Event` with `events.type: "SportsEvent"`, and its competitors, score and phases are extensions named after schema.org where it has a name (MODEL 9.16); `ScheduleEvent` is what goes.
