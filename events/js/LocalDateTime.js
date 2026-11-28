// @ts-check

/**
 * The two kinds of date and time of JSCalendar (RFC 8984, 1.4.4 and 1.4.5), as numbers so that they can be added and compared:
 *
 * - a LocalDateTime (`2026-12-30T09:00:00`, no zone) is a **wall time**: the milliseconds since 1970-01-01T00:00:00 as if the wall were in UTC. It means nothing by itself;
 *   a zone (`Zone`) gives the instant it is.
 * - a UTCDateTime (`2026-12-30T08:00:00Z`) is an **instant**: the milliseconds since 1970-01-01T00:00:00Z.
 *
 * Only what the calendar needs: years 0001 to 9999, whole seconds in the text of an instant and a fraction of up to three digits in a wall time that has one.
 */
export class LocalDateTime {
  static #LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/;

  /** @param {number} y @param {number} mo 1 to 12 @param {number} d @param {number} h @param {number} mi @param {number} s @param {number} ms @returns {number} */
  static #make(y, mo, d, h, mi, s, ms) {
    const date = new Date(0);
    date.setUTCFullYear(y, mo - 1, d);
    date.setUTCHours(h, mi, s, ms);
    return date.getTime();
  }

  /**
   * @param {unknown} text
   * @returns {number | null} The wall time, or nothing if it is not a LocalDateTime of the calendar (a month 13, a 30th of February, a `Z`...)
   */
  static parse(text) {
    const found = typeof text === 'string' ? LocalDateTime.#LOCAL.exec(text) : null;
    if (!found) return null;
    const [y, mo, d, h, mi, s] = found.slice(1, 7).map(Number);
    const ms = found[7] ? Number(found[7].padEnd(3, '0').slice(0, 3)) : 0;
    if (y < 1 || mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return null;
    const wall = LocalDateTime.#make(y, mo, d, h, mi, s, ms);
    return new Date(wall).getUTCDate() === d ? wall : null;
  }

  /**
   * @param {number} wall
   * @returns {string} `2026-12-30T09:00:00`, with `.123` only if there are milliseconds
   */
  static format(wall) {
    const iso = new Date(wall).toISOString();
    const [text, fraction] = [iso.slice(0, 19), iso.slice(20, 23)];
    return fraction === '000' ? text : `${text}.${fraction.replace(/0+$/, '')}`;
  }

  /**
   * @param {unknown} text
   * @returns {number | null} The instant of a UTCDateTime (`2026-12-30T08:00:00Z`), or nothing if it is not one
   */
  static parseUtc(text) {
    if (typeof text !== 'string' || !text.endsWith('Z')) return null;
    return LocalDateTime.parse(text.slice(0, -1));
  }

  /**
   * @param {number} instant
   * @returns {string} `2026-12-30T08:00:00Z`
   */
  static formatUtc(instant) {
    return `${LocalDateTime.format(instant)}Z`;
  }

  /** Milliseconds in a day on the wall */
  static DAY = 86400000;
}
