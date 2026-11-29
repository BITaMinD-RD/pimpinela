// @ts-check

import { LocalDateTime } from 'pimpinela-events/LocalDateTime.js';
import { Duration } from 'pimpinela-events/Duration.js';
import { Zone } from 'pimpinela-events/Zone.js';
import { Ics } from './Ics.js';
import { IcsTime } from './IcsTime.js';
import { Alerts } from './Alerts.js';
import { RRule } from './RRule.js';
import { Relations } from './Relations.js';
import { Locations } from './Locations.js';
import { Participants } from './Participants.js';
import { Links } from './Links.js';
import { Groups } from './Groups.js';
import { Recurrence } from 'pimpinela-events/Recurrence.js';
import { Patch } from 'pimpinela-core/Patch.js';

/**
 * The bridge between JSCalendar events (`pimpinela-events`) and an iCalendar file: `file` writes a list of events as `.ics` text and `read` reads one into events. The mapping is in
 * `ROSETTA.md` section 5 and in the README of the plugin; what is here is a table of the properties that map one to one (`SIMPLE`) and the code of the ones that do not.
 *
 * What a file cannot say, `file` leaves out and says so (`leftOut`): an event with no `start` is not valid iCalendar and a start is never invented. What `read` gives passes the validation of
 * `CalendarEvent` except `calendarIds`, which belongs to the store the events are going into: the caller sets it.
 *
 * @typedef {object} EventIcs.Options
 * @property {Record<string, any>} [calendar] The `Calendar` the events are in: its `name`, `description`, `color` and `timeZone` go in the header of the file
 * @property {string} [prodId] The `PRODID` of the file
 * @property {(id: string) => {name?: string, email?: string, kind?: string, geo?: {lat: number, lon: number}} | null | undefined} [resolve] What an entry of contacts says now, for the references of
 *   the locations and the participants (`LOCATION`, `GEO`, `ATTENDEE`); `kind` is a JSCalendar `Participant` kind. Without it the copy in the event is written
 * @property {boolean | ((uid: string, members: Record<string, any>[]) => boolean)} [groupsAsOne] Write each group (the events that are `relatedTo` a `parent` uid, with that event if it is in the list) as one `VEVENT` from the earliest start to the latest end of its
 *   members, if all of them have a start; one that has a member with none is written as its members are, one by one, and that member is left out (`ROSETTA.md` 5). A function chooses which groups: it gets the uid of the group and its members, and a group it says no to is written as its members are, one by one, each with its `RELATED-TO` to the group (a weekend of races whose sessions
 *   each have their own time)
 * @property {string | Date} [now] The `DTSTAMP` of the events that have no `updated` or `created`: a UTCDateTime, or a `Date` (whole seconds are used); the clock by default
 *
 * @typedef {object} EventIcs.Written
 * @property {string} text The `.ics` file, with CRLF breaks
 * @property {string[]} leftOut The ids of the events that are not in it because they have no `start`
 * @property {string[]} collapsed The uids of the groups that were written as one `VEVENT`
 * @property {string[]} invalid The ids of the events that are not in it because something they say cannot be read (a time, a zone or a duration that is not one)
 *
 * @typedef {object} EventIcs.Read
 * @property {Record<string, any>[]} events In the order of the file, each with `uid` and `events.sources` (`ics`, the `UID`), and no `id` or `calendarIds`
 * @property {Record<string, any> | null} calendar What the header of the file says of the calendar: `name`, `description`, `color`, `timeZone`; nothing if it says none
 * @property {string[]} skipped What was not read: the `UID` of an event with no time at all, or its place in the file (`#3`) if it has none
 */
export class EventIcs {
  static PRODID = '-//Pimpinela//events ics plugin//EN';

  /**
   * @typedef {{key: string, name: string, out: (value: any) => string | null, in: (raw: string) => any}} EventIcs.Simple A property of the event that is one property of the `VEVENT`:
   *   `out` gives the value of the line (nothing if there is none to write) and `in` the value of the property of the event, `undefined` if the line is not one it understands
   */
  /** @param {string} key @param {string} name @returns {EventIcs.Simple} */
  static #text = (key, name) => ({ key, name, out: value => (typeof value === 'string' && value !== '' ? Ics.escape(value) : null), in: raw => Ics.unescape(raw) });

  /** @param {string} key @param {string} name @param {Record<string, string>} words The values of JSCalendar and the words of iCalendar for each @returns {EventIcs.Simple} */
  static #choice = (key, name, words) => ({
    key, name, out: value => (typeof value === 'string' ? words[value] ?? null : null),
    in: raw => Object.keys(words).find(word => words[word] === raw.trim().toUpperCase())
  });

  /** @param {string} key @param {string} name @param {number} min @param {number} max @returns {EventIcs.Simple} */
  static #integer = (key, name, min, max) => ({
    key, name, out: value => (Number.isInteger(value) && value >= min && value <= max ? String(value) : null),
    in: raw => (/^\d+$/.test(raw.trim()) && Number(raw) >= min && Number(raw) <= max ? Number(raw) : undefined)
  });

  /** @param {string} key @param {string} name @returns {EventIcs.Simple} */
  static #utc = (key, name) => ({ key, name, out: value => IcsTime.formatUtc(value), in: raw => IcsTime.parseUtc(raw.trim()) ?? undefined });

  /** The properties of the event that map one to one to a property of the `VEVENT`, in the order they are written */
  static SIMPLE = [
    EventIcs.#text('title', 'SUMMARY'),
    EventIcs.#text('description', 'DESCRIPTION'),
    EventIcs.#choice('status', 'STATUS', { confirmed: 'CONFIRMED', tentative: 'TENTATIVE', cancelled: 'CANCELLED' }),
    EventIcs.#choice('privacy', 'CLASS', { public: 'PUBLIC', private: 'PRIVATE', secret: 'CONFIDENTIAL' }),
    EventIcs.#choice('freeBusyStatus', 'TRANSP', { free: 'TRANSPARENT', busy: 'OPAQUE' }),
    EventIcs.#integer('priority', 'PRIORITY', 0, 9),
    EventIcs.#integer('sequence', 'SEQUENCE', 0, Number.MAX_SAFE_INTEGER),
    EventIcs.#text('color', 'COLOR'),
    EventIcs.#utc('created', 'CREATED'),
    EventIcs.#utc('updated', 'LAST-MODIFIED')
  ];

  /** What a store sets itself and refuses from a client (`CalendarEvent.READ_ONLY`): written when the event has them, never read into the event; the text of the file stays in `ics.created` and `ics.last-modified` */
  static #STORE_SETS = ['created', 'updated'];

  /** The properties the plugin reads or writes itself, which are not kept in an `ics.` extension: the table above and the ones with a code of their own */
  static #OWN = new Set([
    ...EventIcs.SIMPLE.map(simple => simple.name), 'UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'DURATION', 'CATEGORIES', 'EXDATE', 'RDATE', 'RELATED-TO', 'LOCATION', 'GEO', 'CONFERENCE', 'ORGANIZER', 'ATTENDEE', 'URL', 'ATTACH', 'X-PIM-ROLE', 'X-PIM-ROUTE'
  ]);

  /** What an occurrence that is changed leaves out of the master it comes from: what is the master's alone, and what the change of a file is not a change of */
  static #MASTER_ONLY = ['@type', 'uid', 'events.sources', 'recurrenceRules', 'excludedRecurrenceRules', 'recurrenceOverrides', 'relatedTo', 'created', 'updated', 'sequence'];

  /** @param {string} id @returns {string} The `UID` of an event */
  static #uid = id => id;

  // ----------------------------------------------------------------------------------------------------------------------------- writing

  /**
   * @param {Record<string, any>[]} events JSCalendar events, as they are stored
   * @param {EventIcs.Options} [options]
   * @returns {EventIcs.Written}
   */
  static file(events, { calendar, resolve, groupsAsOne = false, prodId = EventIcs.PRODID, now: nowOption = new Date() } = {}) {
    const now = nowOption instanceof Date ? LocalDateTime.formatUtc(Math.floor(nowOption.getTime() / 1000) * 1000) : nowOption;
    /** @type {string[]} */
    const leftOut = [];
    /** @type {string[]} */
    const invalid = [];
    const grouped = groupsAsOne ? Groups.collapse(events, typeof groupsAsOne === 'function' ? groupsAsOne : undefined) : { events, collapsed: [] };
    /** @type {Ics.Component[]} */
    const components = [];
    /** @type {Map<Record<string, any>, Ics.Component>} The component of each event that is in the file */
    const written = new Map();
    for (const event of grouped.events) {
      const id = String(event.id ?? event.uid);
      if (event.start === undefined) leftOut.push(id);
      else {
        try {
          const main = EventIcs.#vevent(event, now, undefined, resolve);
          components.push(main, ...EventIcs.#changes(event, now, resolve));
          written.set(event, main);
        } catch {
          invalid.push(id);
        }
      }
    }
    // The relations need to know which events are in the file: one that has to be written on another event is not written if that one is not there
    const related = Relations.write([...written.keys()].map(event => ({ uid: String(event.uid ?? event.id), relatedTo: event.relatedTo })));
    for (const [event, component] of written) component.properties.push(...(related.get(String(event.uid ?? event.id)) ?? []));
    const header = [Ics.property('VERSION', '2.0'), Ics.property('PRODID', Ics.escape(prodId)), Ics.property('CALSCALE', 'GREGORIAN'), ...EventIcs.#calendarLines(calendar)];
    return { text: Ics.text(Ics.component('VCALENDAR', header, components)), leftOut, invalid, collapsed: grouped.collapsed };
  }

  /** @param {Record<string, any> | undefined} calendar @returns {Ics.Property[]} */
  static #calendarLines(calendar) {
    if (!calendar) return [];
    /** @type {Ics.Property[]} */
    const lines = [];
    if (calendar.name) lines.push(Ics.property('NAME', Ics.escape(calendar.name)), Ics.property('X-WR-CALNAME', Ics.escape(calendar.name)));
    if (calendar.description) lines.push(Ics.property('DESCRIPTION', Ics.escape(calendar.description)), Ics.property('X-WR-CALDESC', Ics.escape(calendar.description)));
    if (calendar.color) lines.push(Ics.property('COLOR', Ics.escape(calendar.color)));
    if (calendar.timeZone) lines.push(Ics.property('X-WR-TIMEZONE', Ics.escape(calendar.timeZone)));
    return lines;
  }

  /**
   * @param {Record<string, any>} event With a `start`
   * @param {string} now
   * @param {number} [recurrenceId] If it is one occurrence of a repeated event that is changed: the wall time it replaces
   * @param {EventIcs.Options['resolve']} [resolve]
   * @returns {Ics.Component}
   * @throws {Error} If a time, a zone or a duration of it cannot be read
   */
  static #vevent(event, now, recurrenceId, resolve) {
    const uid = EventIcs.#uid(String(event.uid ?? event.id));
    const master = recurrenceId === undefined;
    const allDay = event.showWithoutTime === true;
    const zone = allDay || typeof event.timeZone !== 'string' ? null : event.timeZone;
    /** @type {Ics.Property[]} */
    const lines = [Ics.property('UID', Ics.escape(uid)), Ics.property('DTSTAMP', /** @type {string} */ (IcsTime.formatUtc(event.updated ?? event.created ?? now) ?? IcsTime.formatUtc(now)))];
    if (!master) {
      const at = IcsTime.format(recurrenceId, zone, allDay);
      lines.push(Ics.property('RECURRENCE-ID', at.value, at.params));
    }
    lines.push(...EventIcs.#times(event));
    if (master) lines.push(...EventIcs.#recurrence(event, zone, allDay));
    for (const simple of EventIcs.SIMPLE) {
      const value = simple.out(event[simple.key]);
      if (value !== null) lines.push(Ics.property(simple.name, value));
    }
    lines.push(...Locations.write(event, resolve), ...Participants.write(event, resolve), ...Links.write(event));
    const keywords = Object.keys(event.keywords ?? {}).filter(word => event.keywords[word] === true);
    if (keywords.length) lines.push(Ics.property('CATEGORIES', keywords.map(Ics.escape).join(',')));
    if (typeof event['events.role'] === 'string' && event['events.role'] !== '') lines.push(Ics.property('X-PIM-ROLE', Ics.escape(event['events.role'])));
    if (typeof event['events.type'] === 'string' && event['events.type'] !== '') lines.push(Ics.property('X-PIM-TYPE', Ics.escape(event['events.type'])));
    if (Array.isArray(event['events.route'])) lines.push(Ics.property('X-PIM-ROUTE', Ics.escape(JSON.stringify(event['events.route']))));
    if (master) lines.push(...EventIcs.#vendor(event));
    return Ics.component('VEVENT', lines, Alerts.write(event.alerts, String(event.title ?? '')));
  }

  /**
   * @param {Record<string, any>} event A repeated event
   * @param {string | null} zone
   * @param {boolean} allDay
   * @returns {Ics.Property[]} `RRULE` and `EXRULE`, then `EXDATE` for the times its overrides take out and `RDATE` for the ones they add that the rules do not give
   */
  static #recurrence(event, zone, allDay) {
    /** @type {Ics.Property[]} */
    const lines = [];
    for (const [key, name] of /** @type {const} */ ([['recurrenceRules', 'RRULE'], ['excludedRecurrenceRules', 'EXRULE']])) {
      for (const rule of event[key] ?? []) if (Recurrence.check(rule) === null) lines.push(Ics.property(name, RRule.format(rule, { zone, allDay })));
    }
    const { excluded, added } = EventIcs.#overrides(event);
    for (const [name, walls] of /** @type {const} */ ([['EXDATE', excluded], ['RDATE', added]])) {
      if (!walls.length) continue;
      const { params } = IcsTime.format(walls[0], zone, allDay);
      lines.push(Ics.property(name, walls.map(wall => IcsTime.format(wall, zone, allDay).value).join(','), params));
    }
    return lines;
  }

  /**
   * @param {Record<string, any>} event
   * @returns {{excluded: number[], added: number[]}} The wall times, in order, that its overrides take out, and those they bring that the rules do not give
   */
  static #overrides(event) {
    const [excluded, added] = [/** @type {number[]} */ ([]), /** @type {number[]} */ ([])];
    const rules = { ...event, recurrenceOverrides: {} };
    for (const [key, patch] of Object.entries(event.recurrenceOverrides ?? {})) {
      const wall = LocalDateTime.parse(key);
      if (wall === null) continue;
      if (patch?.excluded === true) excluded.push(wall);
      else {
        let given = false;
        try {
          given = Recurrence.ids(rules, { from: wall, to: wall }).includes(key);
        } catch { /* a rule this package cannot expand: the time is added, which is true either way */ }
        if (!given) added.push(wall);
      }
    }
    return { excluded: excluded.sort((a, b) => a - b), added: added.sort((a, b) => a - b) };
  }

  /**
   * @param {Record<string, any>} event A repeated event
   * @param {string} now
   * @param {EventIcs.Options['resolve']} [resolve]
   * @returns {Ics.Component[]} A `VEVENT` with a `RECURRENCE-ID` for each override that changes something (not a time that is only taken out), the event as that time with the patch made
   */
  static #changes(event, now, resolve) {
    /** @type {Ics.Component[]} */
    const changes = [];
    for (const [key, patch] of Object.entries(event.recurrenceOverrides ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const wall = LocalDateTime.parse(key);
      const { excluded, ...changed } = /** @type {Record<string, any>} */ (patch ?? {});
      if (wall === null || excluded === true || !Object.keys(changed).length) continue;
      const base = Object.fromEntries(Object.entries(event).filter(([name]) => !EventIcs.#MASTER_ONLY.includes(name) && !name.startsWith('ics.')));
      changes.push(EventIcs.#vevent({ uid: event.uid ?? event.id, ...Patch.apply({ ...base, start: key }, changed) }, now, wall, resolve));
    }
    return changes;
  }

  /**
   * @param {Record<string, any>} event
   * @returns {Ics.Property[]} What `read` kept in the `ics.` extensions, written back with the name it had (`ics.x-vendor` is `X-VENDOR`), unless the plugin writes that property itself
   */
  static #vendor(event) {
    return Object.entries(event)
      .filter(([key]) => key.startsWith('ics.') && /^[a-z][a-z0-9-]*$/.test(key.slice(4)) && !EventIcs.#OWN.has(key.slice(4).toUpperCase())
        && !(['ics.rrule', 'ics.exrule'].includes(key) && event[key === 'ics.rrule' ? 'recurrenceRules' : 'excludedRecurrenceRules']?.length))
      .flatMap(([key, value]) => [value].flat().filter(item => typeof item === 'string').map(item => Ics.property(key.slice(4), item)));
  }

  /**
   * @param {Record<string, any>} event
   * @returns {Ics.Property[]} `DTSTART` and, if the event has a length, `DTEND`
   * @throws {Error} If the start, the zone or the duration is not readable
   */
  static #times(event) {
    const allDay = event.showWithoutTime === true;
    const zone = allDay ? null : typeof event.timeZone === 'string' ? event.timeZone : null;
    if (zone !== null && !Zone.isKnown(zone)) throw new Error(`unknown time zone ${zone}`);
    const parsed = LocalDateTime.parse(event.start);
    if (parsed === null) throw new Error('unreadable start');
    const start = allDay ? Math.floor(parsed / LocalDateTime.DAY) * LocalDateTime.DAY : parsed;
    const from = IcsTime.format(start, zone, allDay);
    /** @type {Ics.Property[]} */
    const lines = [Ics.property('DTSTART', from.value, from.params)];
    if (event.duration === undefined) return lines;
    const length = Duration.parse(event.duration);
    if (!length) throw new Error('unreadable duration');
    // All day: whole days, a part of a day counts as one more; no days at all is no end (RFC 5545 reads that as one day)
    const end = allDay ? start + (length.days + (length.ms > 0 ? 1 : 0)) * LocalDateTime.DAY : IcsTime.end(start, zone, event.duration);
    if (end !== null && (!allDay || end > start)) {
      const to = IcsTime.format(end, zone, allDay);
      lines.push(Ics.property('DTEND', to.value, to.params));
    }
    return lines;
  }

  // ----------------------------------------------------------------------------------------------------------------------------- reading

  /**
   * @param {string} text An `.ics` file
   * @returns {EventIcs.Read}
   * @throws {Error} If it is not iCalendar: no `VCALENDAR`, or `BEGIN` and `END` that do not match
   */
  static read(text) {
    const calendars = Ics.parse(text).filter(component => component.name === 'VCALENDAR');
    if (!calendars.length) throw new Error('iCalendar: there is no VCALENDAR');
    /** @type {Map<string, string>} The `X-LIC-LOCATION` of each `VTIMEZONE` that has one, by `TZID` */
    const locations = new Map();
    for (const zone of calendars.flatMap(calendar => calendar.components.filter(component => component.name === 'VTIMEZONE'))) {
      const [tzid, location] = [Ics.first(zone, 'TZID')?.value, Ics.first(zone, 'X-LIC-LOCATION')?.value];
      if (tzid && location) locations.set(tzid, location);
    }
    const resolve = (/** @type {string} */ tzid) => IcsTime.zoneOf(tzid, locations.get(tzid));

    const vevents = calendars.flatMap(calendar => calendar.components.filter(inner => inner.name === 'VEVENT'));
    const uidOf = (/** @type {Ics.Component} */ component) => Ics.unescape(Ics.first(component, 'UID')?.value ?? '');
    const masters = new Set(vevents.filter(component => !Ics.first(component, 'RECURRENCE-ID')).map(uidOf).filter(uid => uid !== ''));
    /** @type {Record<string, any>[]} */
    const events = [];
    /** @type {string[]} */
    const skipped = [];
    /** @type {{uid: string, properties: Ics.Property[]}[]} */
    const lines = [];
    for (const [index, component] of vevents.entries()) {
      // A change to one time goes with the event it changes, if that one is in the file; if it is not, it is an event of its own
      if (Ics.first(component, 'RECURRENCE-ID') && masters.has(uidOf(component))) continue;
      const changes = Ics.first(component, 'RECURRENCE-ID') ? [] : vevents.filter(other => Ics.first(other, 'RECURRENCE-ID') && uidOf(other) === uidOf(component) && uidOf(other) !== '');
      const event = EventIcs.#event(component, resolve, changes);
      if (event) {
        events.push(event);
        if (event.uid) lines.push({ uid: event.uid, properties: Ics.all(component, 'RELATED-TO') });
      } else skipped.push(uidOf(component) || `#${index + 1}`);
    }
    const related = Relations.read(lines);
    for (const event of events) if (event.uid && related.has(event.uid)) event.relatedTo = related.get(event.uid);
    return { events, calendar: EventIcs.#calendarOf(calendars[0]), skipped };
  }

  /** @param {Ics.Component} component A `VCALENDAR` @returns {Record<string, any> | null} */
  static #calendarOf(component) {
    const value = (/** @type {string[]} */ ...names) => {
      const found = names.map(name => Ics.first(component, name)).find(Boolean);
      return found ? Ics.unescape(found.value) : undefined;
    };
    const calendar = {
      name: value('NAME', 'X-WR-CALNAME'), description: value('DESCRIPTION', 'X-WR-CALDESC'), color: value('COLOR', 'X-APPLE-CALENDAR-COLOR'),
      timeZone: Zone.isKnown(value('X-WR-TIMEZONE')) ? value('X-WR-TIMEZONE') : undefined
    };
    const kept = Object.fromEntries(Object.entries(calendar).filter(([, text]) => text !== undefined && text !== ''));
    return Object.keys(kept).length ? kept : null;
  }

  /**
   * @param {Ics.Component} component A `VEVENT`
   * @param {(tzid: string) => string | null} resolve
   * @param {Ics.Component[]} [changes] The `VEVENT`s with a `RECURRENCE-ID` and the `UID` of this one, which change one of its times
   * @returns {Record<string, any> | null} The event; nothing if it has no `DTSTART` or `DURATION` or its times cannot be read
   */
  static #event(component, resolve, changes = []) {
    const uid = Ics.unescape(Ics.first(component, 'UID')?.value ?? '');
    /** @type {Record<string, any>} */
    const event = { '@type': 'Event' };
    if (uid) event.uid = uid;
    const times = EventIcs.#readTimes(component, resolve);
    if (!times) return null;
    for (const simple of EventIcs.SIMPLE.filter(item => !EventIcs.#STORE_SETS.includes(item.key))) {
      const line = Ics.first(component, simple.name);
      const value = line ? simple.in(line.value) : undefined;
      if (value !== undefined && value !== '') event[simple.key] = value;
    }
    Object.assign(event, times);
    const keywords = Ics.all(component, 'CATEGORIES').flatMap(line => Ics.split(line.value).map(Ics.unescape)).filter(word => word !== '');
    if (keywords.length) event.keywords = Object.fromEntries(keywords.map(word => [word, true]));
    Object.assign(event, Locations.read(component));
    const participants = Participants.read(component);
    if (participants) event.participants = participants;
    const links = Links.read(component);
    if (links) event.links = links;
    const alerts = Alerts.read(component.components);
    if (alerts) event.alerts = alerts;
    const role = Ics.first(component, 'X-PIM-ROLE');
    if (role) event['events.role'] = EventIcs.#jsonOr(Ics.unescape(role.value));
    const type = Ics.first(component, 'X-PIM-TYPE');
    if (type) event['events.type'] = Ics.unescape(type.value);
    const route = Ics.first(component, 'X-PIM-ROUTE');
    const routeValue = route ? EventIcs.#jsonOr(Ics.unescape(route.value)) : undefined;
    if (Array.isArray(routeValue)) event['events.route'] = routeValue;
    if (uid) event['events.sources'] = [{ provider: 'ics', ref: uid }];
    const consumed = event.start === undefined ? new Set() : EventIcs.#readRecurrence(component, event, changes, resolve);
    const stored = EventIcs.SIMPLE.filter(simple => EventIcs.#STORE_SETS.includes(simple.key)).map(simple => simple.name);
    const kept = component.properties.filter(property => (!EventIcs.#OWN.has(property.name) || stored.includes(property.name)) && !consumed.has(property));
    for (const name of new Set(kept.map(property => property.name))) {
      const values = kept.filter(property => property.name === name).map(property => property.value);
      event[`ics.${name.toLowerCase()}`] = values.length === 1 ? values[0] : values;
    }
    return event;
  }

  /**
   * Puts the recurrence of the `VEVENT` into the event: `RRULE` and `EXRULE` that this package understands (the text of the others stays to be kept), `EXDATE` and `RDATE`, and the changes.
   *
   * @param {Ics.Component} component
   * @param {Record<string, any>} event With a `start`; `recurrenceRules`, `excludedRecurrenceRules` and `recurrenceOverrides` are added to it
   * @param {Ics.Component[]} changes
   * @param {(tzid: string) => string | null} resolve
   * @returns {Set<Ics.Property>} The properties that were understood and are in the event now
   */
  static #readRecurrence(component, event, changes, resolve) {
    /** @type {Set<Ics.Property>} */
    const consumed = new Set();
    const where = { zone: /** @type {string | null} */ (event.timeZone ?? null), allDay: event.showWithoutTime === true };
    for (const [name, key] of /** @type {const} */ ([['RRULE', 'recurrenceRules'], ['EXRULE', 'excludedRecurrenceRules']])) {
      for (const line of Ics.all(component, name)) {
        const rule = RRule.parse(line.value, where);
        if (rule) {
          (event[key] ??= []).push(rule);
          consumed.add(line);
        }
      }
    }
    /** @type {Record<string, any>} */
    const overrides = {};
    const timeOfDay = (/** @type {string} */ start) => (((/** @type {number} */ (LocalDateTime.parse(start))) % LocalDateTime.DAY) + LocalDateTime.DAY) % LocalDateTime.DAY;
    /** @param {Ics.Property} line @param {string} value @returns {string | null} The recurrence id, a LocalDateTime in the zone of the event */
    const keyOf = (line, value) => {
      const read = IcsTime.parse(value.split('/')[0].trim(), line.params, resolve);
      if (!read) return null;
      const wall = read.allDay ? (where.allDay ? read.wall : read.wall + timeOfDay(event.start)) : IcsTime.wallIn(read, where.zone);
      return LocalDateTime.format(where.allDay ? Math.floor(wall / LocalDateTime.DAY) * LocalDateTime.DAY : wall);
    };
    for (const [name, patch] of /** @type {const} */ ([['EXDATE', { excluded: true }], ['RDATE', {}]])) {
      for (const line of Ics.all(component, name)) {
        for (const value of Ics.split(line.value)) {
          const key = keyOf(line, value);
          if (key !== null) overrides[key] = { ...patch };
        }
      }
    }
    const base = EventIcs.#occurrence(event);
    for (const change of changes) {
      const line = /** @type {Ics.Property} */ (Ics.first(change, 'RECURRENCE-ID'));
      const key = keyOf(line, line.value);
      const changed = key === null ? null : EventIcs.#event(change, resolve);
      if (key === null || !changed) continue;
      overrides[key] = changed.status === 'cancelled' ? { excluded: true } : EventIcs.#patch({ ...base, start: key }, EventIcs.#occurrence(changed));
    }
    if (Object.keys(overrides).length) event.recurrenceOverrides = Object.fromEntries(Object.entries(overrides).sort(([a], [b]) => (a < b ? -1 : 1)));
    return consumed;
  }

  /** @param {Record<string, any>} event @returns {Record<string, any>} What of the event can change in one of its times */
  static #occurrence(event) {
    return Object.fromEntries(Object.entries(event).filter(([name]) => !EventIcs.#MASTER_ONLY.includes(name) && !name.startsWith('ics.')));
  }

  /**
   * @param {Record<string, any>} before
   * @param {Record<string, any>} after
   * @returns {Record<string, any>} The patch that makes one the other, a property at a time: its new value, or `null` if it is gone
   */
  static #patch(before, after) {
    /** @type {Record<string, any>} */
    const patch = {};
    for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (JSON.stringify(before[name]) !== JSON.stringify(after[name])) patch[name] = after[name] ?? null;
    }
    return patch;
  }

  /** @param {string} text @returns {any} What a JSON text says, or the text itself if it is not one */
  static #jsonOr(text) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  /**
   * @param {Ics.Component} component
   * @param {(tzid: string) => string | null} resolve
   * @returns {Record<string, any> | null} `start`, `timeZone`, `showWithoutTime` and `duration` of the event; nothing if there is no way to give it a time
   */
  static #readTimes(component, resolve) {
    const startLine = Ics.first(component, 'DTSTART');
    const length = Ics.first(component, 'DURATION')?.value.trim();
    const validLength = length !== undefined && Duration.parse(length) ? length : undefined;
    if (!startLine) return validLength ? { duration: validLength } : null;
    const start = IcsTime.parse(startLine.value, startLine.params, resolve);
    if (!start) return null;
    /** @type {Record<string, any>} */
    const times = { start: LocalDateTime.format(start.wall), timeZone: start.zone, ...(start.allDay && { showWithoutTime: true }) };
    if (start.tzid !== undefined) times['ics.tzid'] = start.tzid;
    const endLine = Ics.first(component, 'DTEND');
    const end = endLine ? IcsTime.parse(endLine.value, endLine.params, resolve) : null;
    const duration = validLength ?? (end ? (start.allDay ? IcsTime.days(start.wall, end.wall) : IcsTime.between(start.wall, IcsTime.wallIn(end, start.zone), start.zone)) : undefined)
      ?? (start.allDay ? 'P1D' : undefined);
    if (duration) times.duration = duration;
    return times;
  }
}
