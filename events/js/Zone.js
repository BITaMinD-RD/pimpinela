// @ts-check

import { LocalDateTime } from './LocalDateTime.js';

/**
 * What a time zone does, with the zone database the platform has (`Intl`, which every browser and Node carry) and nothing else: no zone database ships with the package.
 * A zone is an IANA name (`Europe/Madrid`, `UTC`). It tells the offset at an instant and so changes between a wall time (`LocalDateTime`) and an instant.
 *
 * A wall time that does not exist (the hour skipped when the clock goes forward) is read with the offset from before the change, and one that happens twice (the hour
 * repeated when it goes back) is the first of the two, as RFC 8984, 4.7.2 and RFC 5545, 3.3.5 say.
 */
export class Zone {
  /** @type {Map<string, Intl.DateTimeFormat | null>} */
  static #formats = new Map();

  /** @param {string} name @returns {Intl.DateTimeFormat | null} */
  static #format(name) {
    if (!Zone.#formats.has(name)) {
      try {
        Zone.#formats.set(name, new Intl.DateTimeFormat('en-US', {
          timeZone: name, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
        }));
      } catch {
        Zone.#formats.set(name, null);
      }
    }
    return Zone.#formats.get(name) ?? null;
  }

  /**
   * @param {unknown} name
   * @returns {boolean} Whether the platform knows a zone with that name
   */
  static isKnown(name) {
    return typeof name === 'string' && name !== '' && Zone.#format(name) !== null;
  }

  /**
   * @param {string} name
   * @param {number} instant
   * @returns {number} The wall time in that zone at that instant
   * @throws {RangeError} If the zone is not known
   */
  static toWall(name, instant) {
    if (name === 'UTC') return instant;
    const format = Zone.#format(name);
    if (!format) throw new RangeError(`unknown time zone ${name}`);
    /** @type {Record<string, string>} */
    const parts = {};
    for (const { type, value } of format.formatToParts(new Date(Math.floor(instant / 1000) * 1000))) parts[type] = value;
    const year = parts.era === 'B' ? 1 - Number(parts.year) : Number(parts.year);
    const date = new Date(0);
    date.setUTCFullYear(year, Number(parts.month) - 1, Number(parts.day));
    date.setUTCHours(Number(parts.hour), Number(parts.minute), Number(parts.second), 0);
    return date.getTime() + (((instant % 1000) + 1000) % 1000);
  }

  /**
   * @param {string} name
   * @param {number} instant
   * @returns {number} The offset from UTC at that instant, in milliseconds
   */
  static offsetAt(name, instant) {
    return Zone.toWall(name, instant) - instant;
  }

  /**
   * @param {string} name
   * @param {number} wall
   * @returns {number} The instant at which the clocks of that zone show that wall time
   */
  static toInstant(name, wall) {
    if (name === 'UTC') return wall;
    // The offsets in force a day before and a day after (there is never more than one change within two days)
    const offsets = [...new Set([Zone.offsetAt(name, wall - LocalDateTime.DAY), Zone.offsetAt(name, wall + LocalDateTime.DAY)])];
    const valid = offsets.map(offset => wall - offset).filter(instant => Zone.offsetAt(name, instant) === wall - instant);
    // None: the wall time was skipped, and the offset from before the change is used. Two: it is repeated, and the first is the one
    return valid.length ? Math.min(...valid) : wall - offsets[0];
  }
}
