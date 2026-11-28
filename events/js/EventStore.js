// @ts-check

import { ListStore } from 'pimpinela-core/ListStore.js';
import { StoreError } from 'pimpinela-core/StoreError.js';
import { CalendarEvent } from './CalendarEvent.js';
import { EVENT_CONDITIONS, EVENT_SORTS, EVENT_SORT_FIELDS } from './Conditions.js';
import { Occurrence } from './Occurrence.js';
import { Recurrence } from './Recurrence.js';
import { Stretch } from './Stretch.js';
import { Times } from './Times.js';
import { LocalDateTime } from './LocalDateTime.js';
import { Zone } from './Zone.js';
/** @import { Journal } from 'pimpinela-core/Journal.js' */

/**
 * The `CalendarEvent` store of the contract of events (`MODEL.md` 3): the four verbs of `ListStore` over a list of JSCalendar events, with what is specific to them.
 *
 * - `get` works out `utcStart` and `utcEnd` (`Times`), and accepts occurrence ids (`<id>#<recurrenceId>`, `Occurrence`) beside the ids of events;
 * - `query` takes `expandRecurrences` and `timeZone` (which only reads the bounds) beside what `ListStore.query` takes, understands `after` and `before` (`Stretch`), and with `expandRecurrences` answers with the
 *   occurrence ids of the recurring events inside the stretch; more than `maxExpandedOccurrences` of them is `tooManyOccurrences`;
 * - `set` validates what is written (`CalendarEvent`) and sets `uid`, `created` and `updated`; an occurrence id in `update` or `destroy` is `notFound`, and in `create`, refused.
 *
 * It asks the calendars store for what an event needs of its calendar: the zone in which an event with no zone is read, and which calendars exist. Without it, the zone is `UTC` and
 * `calendarIds` is not checked against anything.
 */
export class EventStore extends ListStore {
  /** @type {{get: (args?: any) => Promise<{list: any[]}>} | null} */
  #calendars;

  /** @type {number} */
  #maxExpanded;

  /** The ids of the calendars that exist, as of the last time they were read; null if there is no store of calendars @type {Set<string> | null} */
  #known = null;

  /**
   * @param {object} options
   * @param {import('pimpinela-core/ListStore.js').ListStore.List} options.list The events, read and written whole
   * @param {{get: (args?: any) => Promise<{list: any[]}>} | null} [options.calendars] The store of the calendars (a `CalendarStore`, or a `WireStore` of them)
   * @param {number} [options.maxExpandedOccurrences] How many occurrences one `query` may expand
   * @param {() => string} [options.newId]
   * @param {Journal} [options.journal]
   * @param {() => string} [options.now] The UTCDateTime of this write (a test gives a fixed one); the clock by default
   */
  constructor({ list, calendars = null, maxExpandedOccurrences = 1000, newId, journal, now }) {
    super({
      list, conditions: EVENT_CONDITIONS, sorts: EVENT_SORTS, newId, journal,
      check: (event, before) => CalendarEvent.check(event, before, { calendars: this.#known }),
      prepare: (event, before) => CalendarEvent.prepare(event, before, now?.())
    });
    this.#calendars = calendars;
    this.#maxExpanded = maxExpandedOccurrences;
  }

  /**
   * Reads the calendars: which exist (for `set`) and the zone each says.
   *
   * @returns {Promise<Map<string, string>>} The zone of each calendar that has one
   */
  async #calendarZones() {
    if (!this.#calendars) return new Map();
    const { list } = await this.#calendars.get({ properties: ['timeZone'] });
    this.#known = new Set(list.map(calendar => calendar.id));
    return new Map(list.filter(calendar => Zone.isKnown(calendar.timeZone)).map(calendar => [calendar.id, calendar.timeZone]));
  }

  /**
   * @param {any} event
   * @param {Map<string, string>} zones
   * @returns {string} The zone its zoneless times are read in: that of its calendar (the first by id if it is in several), and `UTC` if that has no zone. Never the query's
   */
  static #zoneOf(event, zones) {
    const first = Object.keys(event.calendarIds ?? {}).sort()[0];
    return zones.get(first) ?? 'UTC';
  }

  /**
   * @param {any} object An event or an occurrence
   * @param {string} zone
   * @param {string[] | null} properties
   * @returns {any} With `utcStart` and `utcEnd` if it has a place in time, and only those properties if they are asked for
   */
  static #view(object, zone, properties) {
    const span = Times.span(object, zone);
    const whole = { ...object, ...(span && { utcStart: LocalDateTime.formatUtc(span.start), utcEnd: LocalDateTime.formatUtc(span.end) }) };
    return properties === null ? whole : Object.fromEntries(['id', ...properties].filter(name => Object.hasOwn(whole, name)).map(name => [name, whole[name]]));
  }

  /**
   * @param {{ids?: string[] | null, properties?: string[] | null}} [args] `ids` may hold occurrence ids; without them, only whole events
   * @returns {Promise<{state: string, list: any[], notFound: string[]}>} In the order asked. An occurrence is the event with the overrides of its time in (`Occurrence.make`); an excluded
   *   time, or one the rules do not give, is `notFound`
   * @throws {StoreError} `invalidArguments`
   */
  async get({ ids = null, properties = null } = {}) {
    if (ids !== null && !(Array.isArray(ids) && ids.every(id => typeof id === 'string'))) throw new StoreError('invalidArguments', 'ids');
    if (properties !== null && !(Array.isArray(properties) && properties.every(name => typeof name === 'string'))) throw new StoreError('invalidArguments', 'properties');
    const zones = await this.#calendarZones();
    const events = await super.get({ ids: ids === null ? null : [...new Set(ids.flatMap(id => [id, Occurrence.split(id)?.eventId ?? id]))] });
    const byId = new Map(events.list.map(event => [event.id, event]));
    /** @type {any[]} */
    const list = [];
    /** @type {string[]} */
    const notFound = [];
    for (const id of ids ?? [...byId.keys()]) {
      const split = byId.has(id) ? null : Occurrence.split(id);
      const base = byId.get(split?.eventId ?? id);
      const found = !base ? null : split ? Occurrence.of(base, split.recurrenceId) : base;
      if (found) list.push(EventStore.#view(found, EventStore.#zoneOf(base, zones), properties));
      else notFound.push(id);
    }
    return { state: events.state, list, notFound };
  }

  /**
   * @param {object} [args] As `ListStore.query`, and:
   * @param {any} [args.filter] Besides the conditions of `Conditions.js`, `after` and `before` (UTCDateTime, `[after, before)`)
   * @param {{property: string, isAscending?: boolean}[] | null} [args.sort] `start` orders the occurrences by their own time, and puts what has none last in both directions
   * @param {number} [args.position]
   * @param {string | null} [args.anchor]
   * @param {number} [args.anchorOffset]
   * @param {number | null} [args.limit]
   * @param {boolean} [args.calculateTotal]
   * @param {boolean} [args.expandRecurrences] Occurrence ids in place of the ids of the recurring events; needs `after` and `before`
   * @param {string | null} [args.timeZone] The zone in which a LocalDateTime `after` or `before` is read (`UTC` without it); it does not change when an event is: a zoneless event is read in its calendar's zone
   * @returns {Promise<{queryState: string, canCalculateChanges: false, position: number, ids: string[], total?: number}>}
   * @throws {StoreError} `invalidArguments` (`expandRecurrences` without both `after` and `before`, a bad `timeZone`, a bad bound), `tooManyOccurrences`, `unsupportedFilter` (also for a
   *   recurrence rule that has to be gone through and is not understood), `unsupportedSort`, `anchorNotFound`
   */
  async query({ filter = null, sort = null, position = 0, anchor = null, anchorOffset = 0, limit = null, calculateTotal = false, expandRecurrences = false, timeZone = null } = {}) {
    if (typeof expandRecurrences !== 'boolean') throw new StoreError('invalidArguments', 'expandRecurrences');
    if (timeZone !== null && !Zone.isKnown(timeZone)) throw new StoreError('invalidArguments', 'timeZone');
    if (sort !== null && !(Array.isArray(sort) && sort.every(by => typeof by?.property === 'string'))) throw new StoreError('unsupportedSort');
    const unsorted = sort?.find(by => !EVENT_SORTS.includes(by.property));
    if (unsorted) throw new StoreError('unsupportedSort', `property ${unsorted.property}`);

    const bounds = Stretch.window(filter, timeZone ?? 'UTC');
    if (expandRecurrences && (bounds.after === undefined || bounds.before === undefined)) throw new StoreError('invalidArguments', 'expandRecurrences needs both after and before');
    const rewritten = Stretch.rewrite(filter, timeZone ?? 'UTC');
    const zones = await this.#calendarZones();
    const { list, state } = await super.get();

    /** @type {any[]} */
    const rows = [];
    let expanded = 0;
    for (const event of list) {
      const zone = EventStore.#zoneOf(event, zones);
      const recurring = Boolean(event.start) && Recurrence.isRecurring(event);
      if (!(recurring && expandRecurrences)) {
        const span = Times.span(event, zone);
        rows.push({ ...event, '@zone': zone, '@baseId': event.id, '@span': span, '@sort': span?.start, ...(recurring && { '@recurring': true }) });
        continue;
      }
      const window = Stretch.wallWindow(event, typeof event.timeZone === 'string' ? event.timeZone : zone, bounds);
      for (const recurrenceId of Recurrence.ids(event, window)) {
        const occurrence = Occurrence.make(event, recurrenceId);
        const span = Times.span(occurrence, zone);
        if (!Times.inStretch(span, bounds.after, bounds.before)) continue;
        if (++expanded > this.#maxExpanded) throw new StoreError('tooManyOccurrences', `more than ${this.#maxExpanded} occurrences: ask for a shorter stretch`);
        rows.push({ ...occurrence, '@zone': zone, '@baseId': event.id, '@span': span, '@sort': span?.start });
      }
    }

    const sortable = Object.values(EVENT_SORT_FIELDS);
    const view = new ListStore({ list: { read: async () => rows }, conditions: EVENT_CONDITIONS, sorts: sortable });
    const result = await view.query({
      filter: rewritten, position, anchor, anchorOffset, limit, calculateTotal,
      sort: sort && sort.map(by => ({ ...by, property: EVENT_SORT_FIELDS[by.property] }))
    });
    return { ...result, queryState: state };
  }

  /**
   * @param {Parameters<ListStore['set']>[0]} [args]
   * @returns {ReturnType<ListStore['set']>}
   */
  async set(args = {}) {
    await this.#calendarZones();
    return super.set(args);
  }
}
