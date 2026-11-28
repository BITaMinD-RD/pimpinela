// @ts-check

import { Zone } from './Zone.js';

/**
 * What a `Calendar` has to be to be stored (`MODEL.md` 2.1): a name, and optionally a description, a CSS colour, a `sortOrder`, `isVisible`, an IANA `timeZone` (the zone in which the
 * events of the calendar that have none are read) and `sources`. Sharing and rights are not in this draft, so `shareWith` and `myRights` are unknown names; a name with a dot
 * is somebody's extension and is kept.
 */
export class Calendar {
  static #text = (/** @type {unknown} */ value) => typeof value === 'string';

  /** The test of the value of each property, by name */
  static TYPES = /** @type {Record<string, (value: any) => boolean>} */ ({
    id: Calendar.#text,
    name: value => typeof value === 'string' && value !== '',
    description: Calendar.#text,
    color: Calendar.#text,
    sortOrder: value => Number.isInteger(value) && value >= 0,
    isVisible: value => typeof value === 'boolean',
    timeZone: value => value === null || Zone.isKnown(value),
    sources: value => Array.isArray(value) && value.every(source => source && typeof source.provider === 'string' && source.provider !== '' && (source.ref === undefined || typeof source.ref === 'string'))
  });

  /**
   * @param {any} calendar The object about to be stored, with its `id`
   * @returns {string[]} The properties that are wrong; `name` if it is missing
   */
  static check(calendar) {
    if (!calendar || typeof calendar !== 'object' || Array.isArray(calendar)) return ['name'];
    /** @type {Set<string>} */
    const wrong = new Set();
    if (calendar.name === undefined) wrong.add('name');
    for (const [name, value] of Object.entries(calendar).filter(([, value]) => value !== undefined)) {
      if (Object.hasOwn(Calendar.TYPES, name) ? !Calendar.TYPES[name](value) : !name.includes('.')) wrong.add(name);
    }
    if (typeof calendar.id === 'string' && calendar.id.includes('#')) wrong.add('id');
    return [...wrong];
  }

  /**
   * @param {any} calendar An object that passed `check`
   * @param {any} [before] The one it was, if it is a change
   * @returns {any} What is kept: a new calendar has `sortOrder` 0 and is visible if it does not say
   */
  static prepare(calendar, before) {
    return before === undefined ? { sortOrder: 0, isVisible: true, ...calendar } : calendar;
  }
}
