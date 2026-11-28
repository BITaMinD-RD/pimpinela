// @ts-check

import { ListStore } from 'pimpinela-core/ListStore.js';
import { StoreError } from 'pimpinela-core/StoreError.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
import { Calendar } from './Calendar.js';
import { CALENDAR_CONDITIONS, CALENDAR_SORTS } from './Conditions.js';
/** @import { Journal } from 'pimpinela-core/Journal.js' */

/**
 * The `Calendar` store of the contract of events (`MODEL.md` 2.1, 4): the four verbs of `ListStore` over a list of calendars.
 *
 * `set` takes `onDestroyRemoveEvents` (JMAP Calendars). A calendar that has events cannot be destroyed (`calendarHasEvent`) unless it is true: then the events that are only in it are
 * destroyed and the others only lose it from their `calendarIds`. For that it needs the store of the events; without it, a calendar is destroyed without looking.
 */
export class CalendarStore extends ListStore {
  /** @type {{query: (args?: any) => Promise<{ids: string[]}>, get: (args?: any) => Promise<{list: any[]}>, set: (args?: any) => Promise<any>} | null} */
  #events;

  /**
   * @param {object} options
   * @param {import('pimpinela-core/ListStore.js').ListStore.List} options.list The calendars, read and written whole
   * @param {CalendarStore['events']} [options.events] The store of the events that are in them (an `EventStore`, or a `WireStore` of them)
   * @param {() => string} [options.newId]
   * @param {Journal} [options.journal]
   */
  constructor({ list, events = null, newId, journal }) {
    super({ list, conditions: CALENDAR_CONDITIONS, sorts: CALENDAR_SORTS, newId, journal, check: Calendar.check, prepare: Calendar.prepare });
    this.#events = events;
  }

  /**
   * @param {Parameters<ListStore['set']>[0] & {onDestroyRemoveEvents?: boolean}} [args]
   * @returns {ReturnType<ListStore['set']>}
   */
  async set({ onDestroyRemoveEvents = false, ...args } = {}) {
    if (typeof onDestroyRemoveEvents !== 'boolean') throw new StoreError('invalidArguments', 'onDestroyRemoveEvents');
    const events = this.#events;
    if (!events || !args.destroy?.length) return super.set(args);

    /** @type {Record<string, import('pimpinela-core/StoreError.js').StoreError.SetError>} */
    const kept = {};
    const allowed = [];
    for (const id of args.destroy) {
      if (onDestroyRemoveEvents || !(await StoreQuery.ids(events, { filter: { inCalendars: [id] } })).size) allowed.push(id);
      else kept[id] = StoreError.setError('calendarHasEvent');
    }
    const result = await super.set({ ...args, destroy: allowed });
    result.notDestroyed = { ...kept, ...result.notDestroyed };
    if (onDestroyRemoveEvents && result.destroyed.length) await this.#removeFrom(events, result.destroyed);
    return result;
  }

  /**
   * @param {NonNullable<CalendarStore['events']>} events
   * @param {string[]} calendars The ones that no longer exist
   * @returns {Promise<void>} The events that were only in them are destroyed, and the others lose them from `calendarIds`
   */
  async #removeFrom(events, calendars) {
    const { ids } = await events.query({ filter: { inCalendars: calendars } });
    if (!ids.length) return;
    /** @type {string[]} */
    const destroy = [];
    /** @type {Record<string, Record<string, null>>} */
    const update = {};
    for (const event of (await events.get({ ids, properties: ['calendarIds'] })).list) {
      const [gone, left] = [Object.keys(event.calendarIds).filter(id => calendars.includes(id)), Object.keys(event.calendarIds).filter(id => !calendars.includes(id))];
      if (!left.length) destroy.push(event.id);
      else update[event.id] = Object.fromEntries(gone.map(id => [`calendarIds/${id}`, null]));
    }
    await events.set({ update, destroy });
  }
}
