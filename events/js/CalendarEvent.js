// @ts-check

import { Recurrence } from './Recurrence.js';
import { LocalDateTime } from './LocalDateTime.js';
import { Duration } from './Duration.js';
import { Zone } from './Zone.js';

/**
 * What a `CalendarEvent` has to be to be stored (`MODEL.md` 2.2 to 2.4, 3.3): a JSCalendar `Event` with the properties of Pimpinela's `events.` extensions. `check` says which
 * properties of an object are wrong, `prepare` gives the object to keep, with what the store sets itself.
 *
 * The types of the properties are data (`TYPES`), one test each; what is not a property of RFC 8984 or of JMAP Calendars and has no dot in its name is refused (a typo is not
 * silent data), and so is an `events.` name that is not in `EVENTS`. A name with a dot of another owner is kept, whatever it holds.
 */
export class CalendarEvent {
  /** @param {unknown} value @returns {boolean} */
  static #object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  /** @param {(value: any) => boolean} test @returns {(value: any) => boolean} A map by id (or by any key) whose values all pass */
  static #mapOf = test => value => CalendarEvent.#object(value) && Object.values(value).every(test);

  static #text = (/** @type {unknown} */ value) => typeof value === 'string';
  static #bool = (/** @type {unknown} */ value) => typeof value === 'boolean';
  static #flags = CalendarEvent.#mapOf(value => value === true);

  /** The test of the value of each property the store knows, by name: of RFC 8984 (`Event` and what it shares with `Group`), of JMAP Calendars and of Pimpinela's `events.` */
  static TYPES = /** @type {Record<string, (value: any) => boolean>} */ ({
    '@type': value => value === 'Event',
    id: CalendarEvent.#text,
    uid: value => typeof value === 'string' && value !== '',
    calendarIds: value => CalendarEvent.#flags(value) && Object.keys(value).length > 0,
    prodId: CalendarEvent.#text,
    created: value => LocalDateTime.parseUtc(value) !== null,
    updated: value => LocalDateTime.parseUtc(value) !== null,
    sequence: value => Number.isInteger(value) && value >= 0,
    method: CalendarEvent.#text,
    title: CalendarEvent.#text,
    description: CalendarEvent.#text,
    descriptionContentType: CalendarEvent.#text,
    links: CalendarEvent.#mapOf(CalendarEvent.#object),
    locale: CalendarEvent.#text,
    keywords: CalendarEvent.#flags,
    categories: CalendarEvent.#flags,
    color: CalendarEvent.#text,
    recurrenceId: value => LocalDateTime.parse(value) !== null,
    recurrenceIdTimeZone: Zone.isKnown,
    recurrenceRules: value => Array.isArray(value) && value.every(rule => Recurrence.check(rule) === null),
    excludedRecurrenceRules: value => Array.isArray(value) && value.every(rule => Recurrence.check(rule) === null),
    recurrenceOverrides: value => CalendarEvent.#mapOf(CalendarEvent.#object)(value) && Object.keys(value).every(key => LocalDateTime.parse(key) !== null),
    priority: value => Number.isInteger(value) && value >= 0 && value <= 9,
    freeBusyStatus: value => value === 'free' || value === 'busy',
    privacy: value => ['public', 'private', 'secret'].includes(value),
    replyTo: CalendarEvent.#mapOf(CalendarEvent.#text),
    sentBy: CalendarEvent.#text,
    participants: CalendarEvent.#mapOf(CalendarEvent.#object),
    requestStatus: CalendarEvent.#text,
    useDefaultAlerts: CalendarEvent.#bool,
    alerts: CalendarEvent.#mapOf(CalendarEvent.#object),
    localizations: CalendarEvent.#mapOf(CalendarEvent.#object),
    timeZone: value => value === null || Zone.isKnown(value),
    timeZones: CalendarEvent.#mapOf(CalendarEvent.#object),
    start: value => LocalDateTime.parse(value) !== null,
    duration: value => Duration.isValid(value),
    showWithoutTime: CalendarEvent.#bool,
    status: CalendarEvent.#text,
    locations: CalendarEvent.#mapOf(CalendarEvent.#object),
    virtualLocations: CalendarEvent.#mapOf(CalendarEvent.#object),
    relatedTo: CalendarEvent.#mapOf(CalendarEvent.#object),
    utcStart: value => LocalDateTime.parseUtc(value) !== null,
    utcEnd: value => LocalDateTime.parseUtc(value) !== null,
    baseEventId: CalendarEvent.#text,
    isDraft: CalendarEvent.#bool,
    mayInviteSelf: CalendarEvent.#bool,
    mayInviteOthers: CalendarEvent.#bool,
    hideAttendees: CalendarEvent.#bool,
    'events.end': value => LocalDateTime.parse(value) !== null,
    'events.role': CalendarEvent.#text,
    'events.type': CalendarEvent.#text,
    'events.route': value => Array.isArray(value) && value.length >= 2 && value.every(CalendarEvent.#object),
    'events.sources': value => Array.isArray(value) && value.every(source => CalendarEvent.#object(source) && typeof source.provider === 'string' && source.provider !== '' && (source.ref === undefined || typeof source.ref === 'string')),
    'events.pinned': CalendarEvent.#bool
  });

  /** What only the store sets or works out: a client that sends or changes them is refused (`id` is checked by the store of the list, which also refuses it in a patch) */
  static READ_ONLY = ['created', 'updated', 'utcStart', 'utcEnd', 'recurrenceId', 'recurrenceIdTimeZone', 'baseEventId'];

  /** The three that say when, of which at least one has to be there (`MODEL.md` 2.3), in the order errors are listed */
  static TIME = ['start', 'duration', 'events.end'];

  /** What says that an event repeats, and needs a start */
  static RECURRENCE = ['recurrenceRules', 'excludedRecurrenceRules', 'recurrenceOverrides'];

  /**
   * @param {any} event The object about to be stored, with its `id`
   * @param {any} [before] The one it was, if it is a change
   * @param {object} [options]
   * @param {Set<string> | null} [options.calendars] The ids of the calendars that exist, if the store knows them; without them `calendarIds` is only checked to be well made
   * @returns {string[]} The properties that are wrong, in the order of `MODEL.md` 3.3: those that are not valid one by one, in the order they come; then the time ones (`start`, `duration`,
   *   `events.end`), the recurrence ones and `calendarIds`. Nothing: it can be stored
   */
  static check(event, before, { calendars = null } = {}) {
    if (!CalendarEvent.#object(event)) return ['@type'];
    /** @type {Set<string>} */
    const wrong = new Set();
    for (const [name, value] of Object.entries(event).filter(([, value]) => value !== undefined)) {
      const known = Object.hasOwn(CalendarEvent.TYPES, name);
      if (known ? !CalendarEvent.TYPES[name](value) : (!name.includes('.') || name.startsWith('events.'))) wrong.add(name);
    }
    if (typeof event.id === 'string' && event.id.includes('#')) wrong.add('id');
    for (const name of CalendarEvent.READ_ONLY) if (JSON.stringify(event[name]) !== JSON.stringify(before?.[name])) wrong.add(name);

    const has = (/** @type {string} */ name) => event[name] !== undefined;
    if (!CalendarEvent.TIME.some(has)) for (const name of CalendarEvent.TIME) wrong.add(name);
    if (has('start') && has('events.end')) wrong.add('events.end');
    if (!has('start')) {
      for (const name of CalendarEvent.RECURRENCE) if (Object.keys(event[name] ?? {}).length) wrong.add(name);
    }
    if (!has('calendarIds')) wrong.add('calendarIds');
    if (calendars && CalendarEvent.#object(event.calendarIds) && Object.keys(event.calendarIds).some(id => !calendars.has(id))) wrong.add('calendarIds');
    return [...wrong];
  }

  /**
   * @param {any} event An object that passed `check`
   * @param {any} [before] The one it was, if it is a change
   * @param {string} [now] The time to write as the one of this write (a UTCDateTime); the clock by default
   * @returns {any} What is kept: `@type` and `uid` if they were missing (the `uid` is the `id`), `created` on a new one, `updated` on every write
   */
  static prepare(event, before, now = LocalDateTime.formatUtc(Math.floor(Date.now() / 1000) * 1000)) {
    return { '@type': 'Event', ...event, uid: event.uid ?? event.id, ...(before === undefined && { created: now }), updated: now };
  }
}
