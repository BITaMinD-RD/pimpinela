# Events: the model and the contract

DRAFT. It mirrors the contacts `MODEL.md` for calendars and events. What is shared with contacts (the JMAP envelope, errors, limits, the
state and `changes`, the case reader, sign-in) belongs to `core` and is only pointed to here. The comparison with the standards is in
[`ROSETTA.md`](ROSETTA.md), the wire in [`WIRE.md`](WIRE.md), how the cases are read in [`compliance/README.md`](compliance/README.md).
The last section (9) says what was decided and what waits for `core`. Where a draft rule and an implementation differ, the implementation and the cases will win once there is one.

Terms. **Zoneless** is JSCalendar's "floating time" (`timeZone: null`: 09:00 wherever you are). **Floating event** is the calendar
application's word for an event with a duration and no start (a shower after a match). They are different things; this spec says
*zoneless* for the first and *floating* for the second.

## 1. What events is, and what it is not

Three small things plus plugins:

1. **A contract**: `get`, `query`, `set`, `changes` (RFC 8620) over two types, `Calendar` and `CalendarEvent`, with the names, arguments
   and answers of JMAP Calendars where it has them.
2. **An exchange model**: the objects are JSCalendar (RFC 8984) as they are. The wire is `core`'s.
3. **Compliance cases**: `compliance/cases.json`.

Plugins are of the same three kinds as in contacts: **store** (files, SQLite, IndexedDB through the application), **translate** another system
(`caldav`, later Google or 365) and **bring in** files (`ics`).

Not in the package: sports and everything that depends on who looks (see README); drawing; forms; planning; notifications (an `alerts` entry
is data, firing it is the application's); free/busy scheduling and invitations (iTIP, `sendTo`, `replyTo` are stored, never acted on); passwords.

## 2. The data model

### 2.1 Calendar

A `Calendar` holds events. As in JMAP Calendars, an event is in one or more calendars. Properties:

| property | type | notes |
|---|---|---|
| `id` | String | server-set; a store MAY accept one in `create` (`clientId`, as in contacts) |
| `name` | String | required |
| `description` | String? | |
| `color` | String? | CSS color, `#rrggbb` or a name (JSCalendar `color`) |
| `sortOrder` | UnsignedInt | default 0 |
| `isVisible` | Boolean | default true; a client preference kept with the data |
| `timeZone` | TimeZoneId? | IANA name set by the application (`Europe/Madrid`). Events without zone (`timeZone: null`) are read in their calendar's zone; this is how the calendar application's local times map (2.3) |
| `sources` | `Source[]`? | as 2.8 (on a calendar it is a plain name, as it is the store's own type; on events it is `events.sources`) |
| `additionalProperty`-style extensions | | names with a dot, kept and never interpreted (2.4) |

Not in this draft: `shareWith`, `myRights`, `isSubscribed`, default alerts (JMAP Calendars has them; sharing is JMAP Sharing, RFC 9670, and
contacts has not built it either: later, for both packages at once; 9.9).

A calendar has no kind and no role: "a team's calendar", "the matches of a league" is the application's meaning of a calendar and an
`events.role` on the events, not a type here. An application that wants a role on a `Calendar` uses its own dotted extension (`calendar.role`; 9.14).

### 2.2 CalendarEvent

A `CalendarEvent` is a JSCalendar `Event` (`"@type": "Event"`) **stored as is**. The store keeps every property it is given. It interprets
only those listed here. Everything else passes through, and JSCalendar's own unknown-property rule applies: a property that is neither
JSCalendar's nor a name with a dot is refused (`invalidProperties`).

Properties the store looks at (all others of RFC 8984, for example `description`, `keywords`, `categories`, `priority`, `privacy`,
`freeBusyStatus`, `status`, `alerts`, `useDefaultAlerts`, `virtualLocations`, `links`, `localizations`, `color`, `locale`, `prodId`,
`sequence`, `replyTo`, `sentBy`, `method`, are validated for type and stored as they come):

| property | rule |
|---|---|
| `id` | server-set (JMAP) |
| `uid` | JSCalendar's; the same in every system; if missing in `create` the store sets it equal to the new `id` |
| `calendarIds` | JMAP Calendars: `{calendarId: true}`; at least one; every id must exist (`invalidProperties`) |
| `title` | the old `name` of the calendar application |
| `start`, `duration`, `timeZone`, `showWithoutTime` | see 2.3 |
| `recurrenceRules`, `excludedRecurrenceRules`, `recurrenceOverrides` | see 2.5 |
| `recurrenceId`, `recurrenceIdTimeZone` | present only on an occurrence read through its occurrence id (2.5) |
| `created`, `updated` | server-set UTCDateTime; `updated` changes on every write |
| `utcStart`, `utcEnd` | read-only, worked out by the store (2.3); refused if sent |
| `locations`, `participants` | stored as is; references to contacts inside them (2.7) |
| `timeZones` | JSCalendar's custom zones; where the custom `VTIMEZONE` of an imported `.ics` is kept (2.3) |
| `relatedTo` | see 2.6 |
| `events.*` | extensions of this package (2.4) |

Only `Event` exists. A `Task` or a `Group` (JSCalendar's types) is refused with `invalidProperties` on `@type`. `@type` may be left out in `create`
and is stored as `Event`.

### 2.3 Time: complete and incomplete events

JSCalendar needs `start`. The calendar application also has events that do not have one. Pimpinela keeps the JSCalendar properties and adds
one, `events.end`, so that **at least one** of `start`, `duration`, `events.end` is present and these are the only combinations:

| given | is | what the store keeps |
|---|---|---|
| `start` | anchored: where it is, not how long | `start`, no `duration` (**not** `PT0S`; see below) |
| `start` + `duration` | complete | both |
| `events.end` + `duration` | complete, anchored on its end (a trip anchored on its arrival) | both, **no `start`** |
| `events.end` | anchored on its end | `events.end` only |
| `duration` | floating: how long, not where (a shower after a match) | `duration` only |
| `start` + `events.end` (+ `duration`) | refused: `invalidProperties` with `["events.end"]` | |

**Deviation from RFC 8984.** JSCalendar reads a missing `duration` as `PT0S`. In Pimpinela a missing `duration` means "length unknown" (anchored), not zero.
The store keeps the event without `duration` and in `query` it behaves as an instant (the rule below). An export to strict JSCalendar or iCalendar writes it as an
instant (`duration: "PT0S"` / no `DTEND`), so the difference is lost there (9.3).

A client that has a start and an end sends `start` and the `duration` between them: the end is never stored next to a start.
`events.end` is a LocalDateTime read in `timeZone`, like `start`. It is an extension (a dot), because JSCalendar has no end.

- **All day** is the JSCalendar way: `showWithoutTime: true`, `start` at `T00:00:00`, `duration` in whole days (`P1D`), `timeZone` usually `null`.
  The store does not infer it from the times: it is told.
- **`utcStart` and `utcEnd`** (JMAP Calendars, UTCDateTime): worked out by the store for **a single time**, from `start` (or `events.end`)
  and `duration`, in the event's `timeZone` (zoneless and all-day events: in the `timeZone` of their calendar, or `UTC` if it has none; see Time zones below).
  A floating event has neither. With only a start, or only an end, both are that instant. They are what `query` compares.
- **What counts as "in a stretch"** (`after`, `before`, half-open `[after, before)`): an event with a start and an end is in it if
  `utcStart < before` and `utcEnd > after`. An event with no length (only a start, or only an end) is in it if its instant `t` has
  `after <= t < before`, and a start with `PT0S` counts as that. **A floating event is in no stretch.** (The same rules as `Schedule.between`
  of the calendar application.)
- **Time zones.** The zone database is the platform's (JavaScript `Intl`, Python `zoneinfo`); the package ships none. **Two zones, never mixed.** A zoneless event (`timeZone: null`, or all day with none) is **always** read in the `timeZone` of its
  calendar (an event in several calendars: the one whose id sorts first), and in `UTC` only if that calendar has no `timeZone`. So an event has one `utcStart` and one `utcEnd`, the same in `get` and in `query`, whatever the
  query says. The `timeZone` of a query is another thing: it only reads the query's own `after` and `before` when they are LocalDateTimes (no `Z`), and the window of an expansion. A custom `VTIMEZONE` of an imported `.ics` is kept in the event's JSCalendar `timeZones` property (9.10).
- **Not valid outside Pimpinela.** The floating event (only a `duration`) and the one anchored on its end (`events.end`) are not valid JSCalendar or iCalendar. **Pimpinela's own
  format carries all of them, with nothing left out**: the store, a backup, the wire and the move from one Pimpinela store to another keep every event, and a `get` returns it as stored.
  Only an **export to another format**, an `.ics` or a strict JSCalendar file meant for an application that is not Pimpinela, **leaves them out**, never inventing a start, and
  says which: the result of the export has a list of the ids it left out (9.4). What is left out is only an event that **still has no time**: the store does not place a floating member
  (whoever knows the rules does), but the application, before exporting, places it with its rules (the shower right after the match, a trip ending at the start of the next event) and gives
  the exporter complete events. An exporter may also write a group (`relatedTo` `parent` with its members, 2.6) as **one event** that covers all its members, from the earliest start to
  the latest end, once they are all placed: the day of a match from the gathering to the shower, a trip from leaving home to coming back. A floating member nobody placed is listed as left out.
- Durations are JSCalendar's: ISO 8601, with days and weeks **nominal** (`P1D` is one calendar day, 23 or 25 hours when the clock changes) and
  hours, minutes and seconds exact.

### 2.4 Extension properties, with a dot

As in contacts, a property whose name has a dot is an extension of an application or of the package. A store **keeps** it and never
interprets it, except the ones of `events.`. The prefix before the first dot is the owner: `events.` is this package, `calendar.` is
the calendar application, anything else is somebody's. On export to JSCalendar (a file, a vendor) a name `x.y` leaves as the vendor property
of the owner's domain (`<domain>:y`); which domain waits for `core` (9.8), as it does in contacts.

The `events.` names, all optional:

| property | type | meaning |
|---|---|---|
| `events.end` | LocalDateTime | 2.3 |
| `events.type` | String | the kind of event, by the name of a subtype of schema.org's `Event` (`SportsEvent`, `SocialEvent`, `EducationEvent`, `BusinessEvent`, `MusicEvent`, `EventSeries`...); JSCalendar has no kinds. The store does not interpret it; `query` can filter by it (`type`) |
| `events.role` | String | an opaque tag (`gathering`, `core`, `shower`, `trip`, `group`, `session`, `bout`...). The store does not interpret it; `query` can filter by it |
| `events.route` | `Location[]` | the places it goes through, in order: two or more (a leg, a trip); a route of one is refused (`invalidProperties`). Each is a JSCalendar `Location`; by reference when it can be (2.7) |
| `events.sources` | `Source[]` | 2.8 |
| `events.gap` | Duration | only inside a `Relation` of `relatedTo` (2.6): the offset of a temporal relation, `PT0S` when missing, measured from the one that goes before to the one that goes after, positive for a lag and negative for a lead |
| `events.pinned` | Boolean | manual pin for the deletion policy (4), set and removed by a person only; same as `contacts.pinned` |

An unknown `events.` name is refused (`invalidProperties`), so that a typo does not become silent data. Names of other owners are kept.

`events.route` is not `locations`. `locations` is where the event **is**; `route` is where it **goes**. A stay (one place) is only in `locations`; `events.route` is only for two or more places (9.5). The store does not make `locations` and `route` agree.

### 2.5 Recurrence and occurrences

A recurring event is **one** object with `recurrenceRules` (JSCalendar `RecurrenceRule`: `frequency`, `interval`, `byDay`, `count`, `until`...),
optionally `excludedRecurrenceRules`, and `recurrenceOverrides`: a map from the LocalDateTime of an occurrence, as the rules would give it, to a
PatchObject of that occurrence. `{"excluded": true}` takes that time out (iCalendar's `EXDATE`); `{"start": "..."}` moves it, `{"title": "..."}` renames
it (iCalendar's `RECURRENCE-ID` components); a key that is not given by the rules adds a time (`RDATE`). Rules need a `start`: an event with
`recurrenceRules` and no `start` is refused (`invalidProperties`, `["recurrenceRules"]`).

A `RecurrenceRule` means what RFC 5545 3.3.10 says of an `RRULE`, for the Gregorian calendar: every frequency (`secondly` to `yearly`) and every `by...` part, expanding or limiting as the RFC's table says, with `bySetPosition`
picking from the set of each period and `firstDayOfWeek` giving the start of the week for `weekly` and `byWeekNo`. The times are wall times of the event's zone, so a step below a day is arithmetic on the wall. A date that does not exist (the
30th of February) is skipped, not moved. A store refuses (`invalidProperties`) the rules that are out of scope: an `rscale` other than `gregorian` (and so a leap month), a `skip` other than `omit`, and what the RFC does not have.

An **occurrence** is addressed by an **occurrence id**: `<id>#<recurrenceId>`, the id of the event, a `#`, and the LocalDateTime of the
occurrence **before** overrides, in the event's own zone (`swim#2026-12-21T18:00:00`). The store refuses a `#` in any `id` it is given (`invalidProperties`; 9.6). An occurrence
also carries JMAP Calendars' `baseEventId` (the id of the event) and `recurrenceId`. Stores never create these ids; they are made by
`query` when `expandRecurrences` is true, and `get` accepts them.

- `get` of an occurrence id returns the event as the occurrence: the overrides of that time applied, `recurrenceRules`,
  `excludedRecurrenceRules` and `recurrenceOverrides` removed, `recurrenceId` and (when it has a zone) `recurrenceIdTimeZone` added, its own
  `id` the occurrence id, and `uid` the one of the event. A time that the rules do not give, or that is excluded, is `notFound`.
- `get` without `ids` returns only whole events, never occurrences.
- `query` with `expandRecurrences: false` (default) returns event ids, an event being in the stretch if **any** of its times is. With `true` it
  returns, for a recurring event, one occurrence id for each of its times in the stretch; an event that does not recur returns its own id.
  `expandRecurrences: true` needs both `after` and `before`, else `invalidArguments`; a rule with no `count` or `until` is expanded only inside that stretch; a query that would
  return more than `maxExpandedOccurrences` (default 1000 per query) is refused with `tooManyOccurrences` (9.11; WIRE.md).
- `set` and `changes` only know events: an occurrence id in `update`, `create` or `destroy` is `notFound`/`invalidProperties`; to change one
  time you patch `recurrenceOverrides/<recurrenceId>` of the event. `changes` never lists an occurrence id.

### 2.6 Groups: `relatedTo`

An event group of the calendar application (a match with its gathering and its shower) is `relatedTo` (RFC 8984, 4.1.3), a map from a **uid** to a
`Relation` with `relation: {parent|child|first|next|...: true}`:

- every member says `"relatedTo": {"<group uid>": {"@type": "Relation", "relation": {"parent": true}}}`;
- the group is an event in its own right (a stretch of the day, `events.role: "group"`), or it may not exist: JSCalendar allows a `relatedTo` that points to a uid
  that is not in the store, and a store must keep it;
- the store never writes the other direction (`child` on the parent): the members are found with the `parent` condition (3.2). A client may write it, and it is kept;
- the group's time is **not** the members' envelope: the store does not compute one (the calendar application's `EventGroup` does, from the members). If the writer wants
  the group event to cover its members, the writer maintains it.

Order inside a group is by time (and the `first`/`next` relations if the writer uses them), not stored apart.

**Before and after between members.** A plain `.ics` has times but not "the gathering goes before the match, the shower after it, the trip ends where the match starts". Pimpinela stores
that relation too, in `relatedTo`, with the temporal relation types of RFC 9253 as keys of `relation`, in lower case: `finishtostart`, `finishtofinish`, `starttofinish`, `starttostart`.
RFC 9253 reads each key from the event that carries it to the one it points to: `finishtostart` is "when I finish, that one starts", `starttofinish` is "my start is tied to
that one's finish". Pimpinela writes the relation on the **placed** event, the one with no time of its own that the application places relative to the other, never on the match: nothing is
written on the match. That is where RFC 9253 puts it (on the predecessor) for the members that go before; for the ones that go after, RFC 9253 would put it on the event they follow, and the
`ics` plugin moves it there when writing (ROSETTA 5). The offset (RFC 9253's `GAP`, a duration) is the extension `events.gap` on the `Relation`, `PT0S` when missing, and is always measured as
RFC 9253 measures it, from the one that goes before to the one that goes after: positive for a lag (a wait between them), negative for a lead (they overlap):

```json
"relatedTo": {"gameday@example.org": {"@type": "Relation", "relation": {"parent": true}},
              "match@example.org":   {"@type": "Relation", "relation": {"starttofinish": true}, "events.gap": "PT0S"}}
```

This is the shower, whose start is tied to the finish of the match. The gathering carries `finishtostart` pointing to the match (when it finishes the match starts; `events.gap: "PT15M"` if it must
finish a quarter of an hour before); the trip out carries `finishtostart` pointing to the gathering (it ends when the gathering starts); the trip back carries `starttofinish` pointing to the shower,
or to the match if there is no shower. The same relations serve any chain of dependent tasks, as in a Gantt chart, which is what RFC 9253 was written for. These sit beside the `parent` relation to the group.
The store **keeps** them and **does not place by them**: the times are the application's rules (for example, skipping the shower when the day is tight). Whether the store may one day work out `utcStart` and
`utcEnd` of a floating event from the complete one it is tied to waits (9.15). A relation key the store does not know is kept untouched, as JSCalendar asks.

### 2.7 References to contacts

Locations and participants refer **by id** to the entries of `contacts`, never copy them. Decided (9.1):

- A reference is a JSCalendar `Link` with `rel: "describedby"`, `contentType: "application/jscontact+json"` and an `href` of the form
  `urn:pim:contacts:<entryId>`, inside the `links` of a `Location` or a `Participant`:

  ```json
  "locations": {"l1": {"@type": "Location", "name": "North Depot",
    "links": {"k1": {"@type": "Link", "href": "urn:pim:contacts:depot", "rel": "describedby", "contentType": "application/jscontact+json"}}}},
  "participants": {"p1": {"@type": "Participant", "kind": "individual", "roles": {"attendee": true},
    "links": {"k1": {"@type": "Link", "href": "urn:pim:contacts:vega", "rel": "describedby", "contentType": "application/jscontact+json"}}}}
  ```

- The entry is the authority. `name`, `coordinates`, `email` in the same `Location` or `Participant` are an optional copy for whoever cannot resolve the
  reference (an `.ics` export, a client with no contacts). A store never refreshes them; a plugin that exports resolves the reference and writes the current values.
- Which entry may be what: a Site (role `site`) for a `Location`, a Person, a Team or an Organization for a `Participant` (`kind` `individual` or `group`; a Team is `kind: "group"` and the store does not expand its members, the application may; a Site may be a
  `Participant` of `kind: "location"` too). The store does not check the entry exists (the two packages may live in different stores): `References.check`-style checks are
  a separate tool. `query` finds events by the reference: conditions `place` and `participant` (3.2).
- A `Location` with coordinates but no reference is a place that has no entry (a point on a map). `events.route` entries are `Location`s and follow the same rule.
- A kind of event that is only "where I am going and with whom" needs nothing more: the calendar application's `placeId` becomes one `Location` with a reference.

### 2.8 Sources

As in contacts (`Sources`): what each provider said about an event, with its id there: `events.sources: [{provider, ref, name?, fetched?}]`.
`provider` is always present (`ics`, `caldav`, `survey` for what a person typed, or the application's own: a league provider); `ref` is the id in
that provider and may be missing. Several sources per event; what a source said is never edited: the event carries what the person corrected on top. The
condition `source` (`{provider, ref}`) finds "the event whose id in that provider is X", the query a syncer uses most. The event's `uid` is the
identity across systems; the id each system gives it is a source. A `Calendar` carries `sources` the same way.

For plugins: `ics` writes `{provider: "ics", ref: <UID>}` (and `#<RECURRENCE-ID>` is **not** part of the ref, because a change to one time becomes an override,
see ROSETTA.md); `caldav` writes `{provider: "caldav", ref: <href>, name: <etag>}`... (where the ETag really goes waits for `core`; 9.7).

### 2.9 What stays out

Sports: `Match`, `MatchBook`, `Competition`, `Standings`, `Participation`, `Agenda`, `TeamPreferences`, `Planner`. A match is a calendar-application object that
may be written as an event: `title`, time, a Site, `events.role`, `relatedTo` for its gathering and shower, and `calendar.*` extensions for whatever the
application wants kept next to it. A competition or a team's calendar is a `Calendar`. Nothing here says what a round or a score is.

## 3. The store contract

### 3.1 The four verbs

Every store answers `get`, `query`, `set` and `changes` for `Calendar` and for `CalendarEvent`, with the arguments, answers and errors of RFC 8620, as in
contacts (`core` has the text). What is specific:

| verb | arguments beyond RFC 8620 | notes |
|---|---|---|
| `CalendarEvent/get` | `ids` may hold occurrence ids; `properties` as in JMAP | 2.5 |
| `CalendarEvent/query` | `expandRecurrences` (Boolean, default false), `timeZone` (TimeZoneId, default `UTC`) | `timeZone` is the zone in which an `after` or `before` with no `Z` (a LocalDateTime) is read, and nothing else: it does not change the zone in which an event is read (2.3); `expandRecurrences: true` needs `after` and `before` (2.5) |
| `CalendarEvent/set` | as JMAP; `update` is a PatchObject over the JSCalendar object (paths with `/`, `null` removes) | the patch may reach inside `recurrenceOverrides`, `locations`, `participants`, `relatedTo`, `events.route` |
| `CalendarEvent/changes` | as JMAP | ids of events, never of occurrences |
| `Calendar/set` | `onDestroyRemoveEvents` (Boolean, default false) | 4 |

`query` returns only ids; the objects come from `get`. `canCalculateChanges` is always `false` (as in contacts). A store without an
engine for recurrence cannot answer `expandRecurrences` or a `query` with `after`/`before` over a recurring event: it says so with
`unsupportedFilter` (and the client expands by itself); the cases that need it are marked `optional: recurrence`.

### 3.2 Conditions and sorts, as data

As in contacts they are tables, not code in the spec: an unknown condition is `unsupportedFilter`, an unknown sort `unsupportedSort`; `AND`, `OR`, `NOT`.

`CalendarEvent` conditions (JMAP Calendars names where they exist):

| condition | value | matches |
|---|---|---|
| `uid` | String | the event with that `uid` (or the id: both are checked, id first) |
| `inCalendars` | `Id[]` | events in any of those calendars |
| `after`, `before` | UTCDateTime, or LocalDateTime read in the `timeZone` of the query | the stretch rule of 2.3, `[after, before)`; either may be missing |
| `text` | String | `title`, `description`, `locations/*/name`, `participants/*/name`, tolerant (case, accents) |
| `title`, `description`, `location` | String | the same in that property only (`location`: names of `locations`) |
| `role` | String | `events.role` equals it |
| `parent` | uid | `relatedTo` has that uid with `relation.parent` |
| `source` | `{provider, ref?}` | some entry of `events.sources` |
| `place` | contact id | a `locations` or an `events.route` entry has the reference (2.7) |
| `participant` | contact id | a `participants` entry has the reference |

Sorts: `start` (by `utcStart`, else `utcEnd`; **what has none, the floating events, last in both directions**; with occurrences, by the time of
each), `uid`, `title`, `updated`.
`Calendar` conditions: `name`, `isVisible`, `source`; sorts: `sortOrder`, `name`.

### 3.3 Set, validation

`set` has no multi-object transaction (as JMAP and contacts): each object goes or not by itself; a refused one comes back in `notCreated`/`notUpdated`/`notDestroyed`.
`invalidProperties` carries `properties`, the paths of what is wrong. The store checks, besides the JSCalendar types of what it
interprets: `start` and `events.end` are LocalDateTimes, `duration` an ISO 8601 duration, `timeZone` a known zone or `null`;
the combinations of 2.3; no `recurrenceRules` without `start`; `calendarIds` existing; no `#` in a given `id`; an `events.route` of two or more places; read-only properties not sent (`id`, `utcStart`, `utcEnd`, `created`, `updated`, `recurrenceId`);
no unknown JSCalendar-looking property; an unknown `events.` name. A patch is applied and then the **whole** result is validated: a patch that leaves an event with no time at all
is refused and nothing changes. `create` may carry an `id` (optional `clientId`, as in contacts); whoever creates uses the id that comes back.

### 3.4 State

As in contacts and `core`: the state is an opaque string (the JavaScript store makes it a fingerprint of what is stored); it belongs to the type
(`Calendar`, `CalendarEvent`); `ifInState` and `changes` work as there. `core` owns the text.

## 4. Deleting

As in contacts, the application chooses the policy, as data; the package has the mechanism and a default. The relations in events are two:

- **calendar and its events** (`calendarIds`): `Calendar/set` `destroy` of a calendar that has events is refused with `calendarHasEvent` (JMAP Calendars) unless
  `onDestroyRemoveEvents: true`. Then the events that are only in it are destroyed and the others only lose that `calendarIds` entry. This is the policy `block` (default) or `cascade`; the application
  may also ask for `ask` and `detach` (the events are kept in no calendar: not allowed by 2.2, so `detach` is not offered here).
- **parent and members** (`relatedTo`): the same policy object as contacts (`contents`: `block`, `detach`, `cascade`, `ask`; `confirm`; `except` by `events.role`), with `from` and `to` as
  `events.role` values. Default: `detach` (the members stay, their `relatedTo` points to nothing, which JSCalendar allows).
- The **pin** `events.pinned` is manual only, as in contacts; `keep` is the application's own predicate.
- A reference to a contact (2.7) is a link of the other package: deleting a Site in contacts does not touch events; whether it should block is the application's `References` line.
  Both packages say what they would leave dangling, the application decides.

## 5. Plugins

| plugin | does | notes |
|---|---|---|
| `ics` | iCalendar file to events and back (RFC 5545, with RFC 7986, 9073, 9074 where used) | from `lib/ics` (parse and write) and `lib/calendar-ics`. Table in ROSETTA.md. Events with no `start` or with `events.end` (not valid iCalendar) are left out of the file and the export returns the list of their ids (2.3, 9.4) |
| `caldav` | translates a CalDAV server (RFC 4791; JMAP Calendars if the server has them) | one `Calendar` per collection; `ref` is the href |
| `survey` | what a person types by hand | the provider name for hand-made events |

What a plugin cannot say goes in a dotted extension (`ics.x-prop`...) so it can come back; same rule as `jscontact.extra` in contacts.

## 6. Responsibilities

| | events | the store | the application |
|---|---|---|---|
| The contract | verbs, answers, conditions, validation rules | implements them | uses them |
| Time | the combinations of 2.3, the stretch rule, occurrence ids | the recurrence engine, the zone database | which events exist, which zone to show |
| Recognition | `uid`, `sources`, the `source` condition | fast if its engine can | which providers exist |
| Groups | `relatedTo`, the `parent` condition | | builds a group's envelope, orders and places, works out trips |
| Contacts | the reference format (2.7) | none | resolves it, adds a line to its `References` |
| Deletion | mechanism and default policy | writes the result | the policy as data |
| Persistence, caching, cross-tab notices | none | yes | picks the engine |
| UI, forms, alerts firing, routes | none | none | all of it |

## 7. Relation to JMAP Calendars

JMAP Calendars (an IETF draft as far as this draft knows: check the status before relying on any detail) defines `Calendar`, `CalendarEvent`, `CalendarEventNotification`,
`ParticipantIdentity`, `Principal` extensions, `CalendarEvent/parse`, `/copy`, and sharing. Used here: `Calendar`, `CalendarEvent` with `get`, `query`, `set`, `changes`,
`calendarIds`, `utcStart`, `utcEnd`, `expandRecurrences`, the `after`/`before`/`inCalendars`/`text` filters, `onDestroyRemoveEvents`, `calendarHasEvent`. Not used: notifications,
identities, `parse`, `copy`, `queryChanges`, scheduling (`sendSchedulingMessages`), `isOrigin` (one event is one object here). `baseEventId` and `recurrenceId` appear on occurrences only (2.5). Differences chosen: occurrence ids are
`<id>#<recurrenceId>` (9.6); the client may bring an `id` (`clientId`); `events.` extensions.

## 8. Not done

The JavaScript store in [`../js`](../js/) and the Python store in [`../python`](../python/) implement sections 2 to 4 and pass the cases (the recurrence rules they understand are listed in the README of the first; the second says where it differs on purpose); the `ics` plugin in [`../plugins/ics`](../plugins/ics/) is the only plugin; nothing else is implemented: the plugin is JavaScript only, and there is no other plugin. Besides:

- **Organizer and owner.** Not now. When it comes, the owner is a `Participant` with `roles.owner` that references a Person of contacts (9.2).
- **Sharing and rights** (`shareWith`, `myRights`): not now (9.9).
- Alerts that reference a contact (9.13).

Section 9 says what was decided and what waits.

## 9. Decided, and left for later

1. **The reference to a contact.** Decided: the JSCalendar `Link` with `rel: "describedby"`, `contentType: "application/jscontact+json"` and `href: "urn:pim:contacts:<entryId>"`, inside a `Location` or a
   `Participant` (2.7), because it is standard JSCalendar and a client that does not know Pimpinela keeps it. A Team as a `Participant` is `kind: "group"`; the store does not expand its members (the application may).
2. **Organizer and owner.** Not now (section 8). When it comes, the owner is a `Participant` with `roles.owner` that references a Person of contacts.
3. **`start` with no `duration`.** Decided: in Pimpinela it means "length unknown" (anchored), not zero, a deviation from RFC 8984 (2.3). The store keeps it without `duration`; `query` treats it as an instant; an export
   to strict JSCalendar or iCalendar writes it as an instant (`PT0S` / no `DTEND`).
4. **Events that are not valid JSCalendar/iCalendar** (floating; anchored on its end). Decided: Pimpinela's own format carries all of them. An export to `.ics` or to a strict JSCalendar file for an application that is not Pimpinela
   leaves out those that still have no time and returns the list of the ids it left out, never inventing a start (2.3; ROSETTA 5; a note in `compliance/README.md`). Before exporting, the application
   places the floating members with its rules and gives the exporter complete events; a group whose members are all placed may be written as one event covering them, from the earliest start to the latest end.
5. **`locations` and `events.route`.** Decided: a stay (one place) is only in `locations`; `events.route` is for two or more places, and a route of one is refused (`invalidProperties`) (2.4).
6. **Occurrence ids.** Decided: `<id>#<recurrenceId>` stays; the store refuses a `#` in any `id` it is given (`invalidProperties`). Occurrences also carry `baseEventId` and `recurrenceId` (2.5).
7. **CalDAV ETag and per-object versions.** Waits for `core`: decided once for contacts and events together, with contacts' question about the granularity of the state.
8. **Vendor domain of dotted names on export, and the capability names.** The capability names are decided: `urn:pimpinela:events` here and `urn:pimpinela:contacts` in contacts (`core/spec/WIRE.md`).
   The vendor domain of the dotted names on export waits for `core`, for both packages at once.
9. **Sharing and rights** (`shareWith`, `myRights`). Not now; later, for contacts and events at the same time, per calendar.
10. **Time zones.** Decided: a `Calendar` has a `timeZone` (IANA, set by the application); events without zone are read in their calendar's zone (`UTC` if it has none), never in the zone of a query, which only reads the bounds of that query; the zone database is the platform's (JavaScript `Intl`,
    Python `zoneinfo`); a custom `VTIMEZONE` of an imported `.ics` is kept in the event's JSCalendar `timeZones` property (2.3).
11. **Limits of expansion.** Decided: `expandRecurrences: true` needs both `after` and `before` (else `invalidArguments`); a rule with no `count` or `until` is expanded only inside that stretch; a query that
    would return more than `maxExpandedOccurrences` (default 1000 per query) is refused with `tooManyOccurrences` (WIRE.md).
12. **Cross-collection cases** (a calendar with its events). Waits for `core`: the case format will get `items` as a map by type, and those cases are written then (`compliance/README.md`).
13. **Alerts, attachments, `localizations`.** Stored as JSCalendar says; no cases yet. An alert cannot reference a contact for now.
14. **`Calendar` role or kind.** Decided: no property of the package; the application uses its own dotted extension (for example `calendar.role`).
15. **Placing floating events from their relations.** Later: whether the store may compute `utcStart`/`utcEnd` of a floating event from the complete one it is tied to by a temporal relation (2.6). For now the store keeps the relation and the application places.
16. **Kinds of event, and a match.** Decided: the kind is `events.type` with the name of a schema.org `Event` subtype, so nothing is invented. A match is an event (schema.org's `SportsEvent` is a subtype of `Event`): it is stored as a JSCalendar `Event` with `events.type: "SportsEvent"`, and what only a match has (`homeTeam`, `awayTeam`, `competitor`, `sport`, `referee`, as schema.org names them, pointing to contacts; the score, which schema.org lacks) are extensions of the application for now. Whether Pimpinela defines them as a sports profile waits until a second application needs them. Its states follow schema.org's `eventStatus` (scheduled, postponed, rescheduled, cancelled, moved online); a season is an `EventSeries`, and a Grand Prix or a fight night a `SportsEvent` whose sessions or bouts are its members (`relatedTo` parent, schema.org's `subEvent`; their `events.role` is `session` or `bout`, `core` for the main race or the main event, and the weekend or the night is itself `relatedTo` parent of the season). A writer that gives each session its own `VEVENT` does not collapse such a group (`groupsAsOne` as a function, `events/plugins/ics`).
