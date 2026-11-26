# Events: the model and the contract

DRAFT. It mirrors the contacts `MODEL.md` for calendars and events. What is shared with contacts (the JMAP envelope, errors, limits, the
state and `changes`, the case reader, sign-in) belongs to `core` and is only pointed to here. The comparison with the standards is in
[`ROSETTA.md`](ROSETTA.md), the wire in [`WIRE.md`](WIRE.md), how the cases are read in [`compliance/README.md`](compliance/README.md).
The last section (9) lists the open questions. Where a draft rule and an implementation differ, the implementation and the cases will win once there is one.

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
| `timeZone` | TimeZoneId? | the zone used to read zoneless and all-day times when the caller gives none |
| `sources` | `Source[]`? | as 2.8 (on a calendar it is a plain name, as it is the store's own type; on events it is `events.sources`) |
| `additionalProperty`-style extensions | | names with a dot, kept and never interpreted (2.4) |

Not in this draft: `shareWith`, `myRights`, `isSubscribed`, default alerts (JMAP Calendars has them; sharing is JMAP Sharing, RFC 9670, and
contacts has not built it either: open question 9.9).

A calendar has no kind and no role: "a team's calendar", "the matches of a league" is the application's meaning of a calendar and an
`events.role` on the events, not a type here.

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
| `relatedTo` | see 2.6 |
| `events.*` | extensions of this package (2.4) |

Only `Event` exists. A `Task` or a `Group` (JSCalendar's types) is refused with `invalidProperties` on `@type`. `@type` may be left out in `create`
and is stored as `Event`.

### 2.3 Time: complete and incomplete events

JSCalendar needs `start`. The calendar application also has events that do not have one. Pimpinela keeps the JSCalendar properties and adds
one, `events.end`, so that **at least one** of `start`, `duration`, `events.end` is present and these are the only combinations:

| given | is | what the store keeps |
|---|---|---|
| `start` | anchored: where it is, not how long | `start`, no `duration` (it reads as `PT0S` in JSCalendar; see 9.3) |
| `start` + `duration` | complete | both |
| `events.end` + `duration` | complete, anchored on its end (a trip anchored on its arrival) | both, **no `start`** |
| `events.end` | anchored on its end | `events.end` only |
| `duration` | floating: how long, not where (a shower after a match) | `duration` only |
| `start` + `events.end` (+ `duration`) | refused: `invalidProperties` with `["events.end"]` | |

A client that has a start and an end sends `start` and the `duration` between them: the end is never stored next to a start.
`events.end` is a LocalDateTime read in `timeZone`, like `start`. It is an extension (a dot), because JSCalendar has no end.

- **All day** is the JSCalendar way: `showWithoutTime: true`, `start` at `T00:00:00`, `duration` in whole days (`P1D`), `timeZone` usually `null`.
  The store does not infer it from the times: it is told.
- **`utcStart` and `utcEnd`** (JMAP Calendars, UTCDateTime): worked out by the store for **a single time**, from `start` (or `events.end`)
  and `duration`, in the event's `timeZone` (zoneless and all-day events: in the calendar's `timeZone`, or `UTC` if it has none).
  A floating event has neither. With only a start, or only an end, both are that instant. They are what `query` compares.
- **What counts as "in a stretch"** (`after`, `before`, half-open `[after, before)`): an event with a start and an end is in it if
  `utcStart < before` and `utcEnd > after`. An event with no length (only a start, or only an end) is in it if its instant `t` has
  `after <= t < before`, and a start with `PT0S` counts as that. **A floating event is in no stretch.** (The same rules as `Schedule.between`
  of the calendar application.)
- Durations are JSCalendar's: ISO 8601, with days and weeks **nominal** (`P1D` is one calendar day, 23 or 25 hours when the clock changes) and
  hours, minutes and seconds exact.

### 2.4 Extension properties, with a dot

As in contacts, a property whose name has a dot is an extension of an application or of the package. A store **keeps** it and never
interprets it, except the ones of `events.`. The prefix before the first dot is the owner: `events.` is this package, `calendar.` is
the calendar application, anything else is somebody's. On export to JSCalendar (a file, a vendor) a name `x.y` leaves as the vendor property
of the owner's domain (`<domain>:y`); which domain is open (9.8), as it is in contacts.

The `events.` names, all optional:

| property | type | meaning |
|---|---|---|
| `events.end` | LocalDateTime | 2.3 |
| `events.role` | String | an opaque tag (`gathering`, `core`, `shower`, `trip`, `group`...). The store does not interpret it; `query` can filter by it |
| `events.route` | `Location[]` | the places it goes through, in order: none, one for a stay, two for a leg. Each is a JSCalendar `Location`; by reference when it can be (2.7) |
| `events.sources` | `Source[]` | 2.8 |
| `events.pinned` | Boolean | manual pin for the deletion policy (4), set and removed by a person only; same as `contacts.pinned` |

An unknown `events.` name is refused (`invalidProperties`), so that a typo does not become silent data. Names of other owners are kept.

`events.route` is not `locations`. `locations` is where the event **is**; `route` is where it **goes**. The store does not make them agree; a stay may use either
(9.5).

### 2.5 Recurrence and occurrences

A recurring event is **one** object with `recurrenceRules` (JSCalendar `RecurrenceRule`: `frequency`, `interval`, `byDay`, `count`, `until`...),
optionally `excludedRecurrenceRules`, and `recurrenceOverrides`: a map from the LocalDateTime of an occurrence, as the rules would give it, to a
PatchObject of that occurrence. `{"excluded": true}` takes that time out (iCalendar's `EXDATE`); `{"start": "..."}` moves it, `{"title": "..."}` renames
it (iCalendar's `RECURRENCE-ID` components); a key that is not given by the rules adds a time (`RDATE`). Rules need a `start`: an event with
`recurrenceRules` and no `start` is refused (`invalidProperties`, `["recurrenceRules"]`).

An **occurrence** is addressed by an **occurrence id**: `<id>#<recurrenceId>`, the id of the event, a `#`, and the LocalDateTime of the
occurrence **before** overrides, in the event's own zone (`swim#2026-12-21T18:00:00`). Stores never create these ids; they are made by
`query` when `expandRecurrences` is true, and `get` accepts them.

- `get` of an occurrence id returns the event as the occurrence: the overrides of that time applied, `recurrenceRules`,
  `excludedRecurrenceRules` and `recurrenceOverrides` removed, `recurrenceId` and (when it has a zone) `recurrenceIdTimeZone` added, its own
  `id` the occurrence id, and `uid` the one of the event. A time that the rules do not give, or that is excluded, is `notFound`.
- `get` without `ids` returns only whole events, never occurrences.
- `query` with `expandRecurrences: false` (default) returns event ids, an event being in the stretch if **any** of its times is. With `true` it
  returns, for a recurring event, one occurrence id for each of its times in the stretch; an event that does not recur returns its own id.
  Expansion is limited by `core`'s limits (a rule without end needs a stretch; see WIRE.md).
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

### 2.7 References to contacts

Locations and participants refer **by id** to the entries of `contacts`, never copy them. The proposal (open: 9.1):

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
- Which entry may be what: a Site (role `site`) for a `Location`, a Person, a Team or an Organization for a `Participant` (`kind` `individual` or `group`; a Site may be a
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
see ROSETTA.md); `caldav` writes `{provider: "caldav", ref: <href>, name: <etag>}`... (open: where the ETag goes; 9.7).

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
| `CalendarEvent/query` | `expandRecurrences` (Boolean, default false), `timeZone` (TimeZoneId, default `UTC`) | `timeZone` is the zone used to read zoneless and all-day events when comparing with `after` and `before` |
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
| `after`, `before` | UTCDateTime | the stretch rule of 2.3, `[after, before)`; either may be missing |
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
the combinations of 2.3; no `recurrenceRules` without `start`; `calendarIds` existing; read-only properties not sent (`id`, `utcStart`, `utcEnd`, `created`, `updated`, `recurrenceId`);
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
| `ics` | iCalendar file to events and back (RFC 5545, with RFC 7986, 9073, 9074 where used) | from `lib/ics` (parse and write) and `lib/calendar-ics`. Table in ROSETTA.md. Events with no `start` or with `events.end` are written as the closest complete event or left out (9.4) |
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
identities, `parse`, `copy`, `queryChanges`, scheduling (`sendSchedulingMessages`), `baseEventId` and `isOrigin` (one event is one object here). Differences chosen: occurrence ids are
`<id>#<recurrenceId>` (9.6); the client may bring an `id` (`clientId`); `events.` extensions.

## 8. Not done

Everything in this draft: nothing is implemented. Section 9 lists what needs a decision first.

## 9. Open questions

1. **The reference to a contact.** `Link` with `rel: "describedby"` and `urn:pim:contacts:<id>` (2.7) is a guess. Alternatives: an extension property `events.contact` on `Location` and
   `Participant` with the id (simpler, not a standard, invisible to a plain JSCalendar client); a `uid` URN of the card instead of the entry id (the entry's `id` plays the role of
   JSContact's `uid`, so it is the same string, but the URN should then be `urn:uuid:` only if ids are UUIDs, which they are not today); JMAP Calendars' `participants/*/scheduleId` for people
   with an address. Also: should a `Participant` that is a Team have `kind: "group"` and members expanded by the application?
2. **Organizer and owner.** JSCalendar says who is who through `participants` with `roles` (`owner`, `chair`...) and `replyTo`. The application has no organizer today. Is the owner a
   reference to a Person in contacts, or the signed-in account (core's sign-in)? Needed for the JMAP `owner` and `attendee` filters, not drafted here.
3. **`start` alone is a zero-length event.** JSCalendar reads a missing `duration` as `PT0S`. The calendar application distinguishes "anchored: where it is, not how long" (an hour still to be
   confirmed) from a zero duration, and both behave the same today in `between`. If the distinction matters, an `events.open: true` flag or a `duration: null` is needed. The draft says: missing is zero.
4. **Events that are not valid JSCalendar.** A floating event has no `start`; one anchored on its end has `events.end`. A strict JSCalendar consumer rejects both. Should the export to JSCalendar (not iCalendar) drop them,
   write a placeholder start, or carry them with a vendor property? iCalendar has the same problem (`DTSTART` is required without `METHOD`).
5. **`locations` and `events.route` overlap** for a one-place route. Should a stay be only in `locations`, and `route` only for two or more places? Today the calendar application keeps `placeId` and derives `route` of one.
6. **Occurrence id format.** `<id>#<recurrenceId>` in the event's zone. JMAP Calendars (as far as I know) has no fixed shape and uses `recurrenceId` + `baseEventId` with ids made by the server; if it has since
   fixed one, use it. A `#` inside an `id` must then be forbidden by the store (the draft does not say).
7. **CalDAV ETag and per-object versions.** The state is of the whole type; CalDAV and Odoo have a version per object. Where does the ETag go (`events.sources[].name`? a field `etag`?). Same granularity question as contacts 3c.
8. **Vendor domain** of the dotted names on export to strict JSCalendar (`<domain>:role`) and the capability name for `using`. Same as contacts section 9, item 5.
9. **Sharing and rights**: calendars have `shareWith` and `myRights` in JMAP Calendars. Not built in contacts either; do both at the same time, per calendar.
10. **Time zones.** The store needs an IANA zone database to compute `utcStart`/`utcEnd` and to expand rules. Core should say which (and how `VTIMEZONE` from an `.ics` that has custom zones is kept: `timeZones` property of JSCalendar's `Event`?).
11. **Limits of expansion**: a rule with no `count` or `until`, and how many occurrences one `query` may return. `core` has limits; events needs its own (`maxExpandedOccurrences`).
12. **Cross-collection cases**: the compliance format has one `items` per case, so the cases about a calendar and its events together (destroy with `onDestroyRemoveEvents`, `calendarHasEvent`) cannot be written yet. Either the format gets a second dataset (`items` as a map), or they are run through the wire only. It is a change in `core`.
13. **Alerts, attachments and `localizations`** are stored but have no cases; whether an `alerts` entry may refer to a contact (who is told) is not decided.
14. **Whether `Calendar` needs `role`/`kind`** for "my own", "a team's", "a league's" calendar (the application can use an extension). Same as contacts' roles on entries.
