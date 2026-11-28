// @ts-check

/**
 * An ISO 8601 duration as JSCalendar writes it (RFC 8984, 1.4.6: `P1D`, `PT1H30M`, `P2W`, `PT0S`), told apart in what it is made of, because JSCalendar says that
 * days and weeks are **nominal** (one calendar day, 23 or 25 hours when the clock changes) and hours, minutes and seconds are **exact**.
 *
 * @typedef {{negative: boolean, days: number, ms: number}} Duration.Parts `days` includes the weeks; `ms` is the exact part
 */
export class Duration {
  static #PATTERN = /^(-)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:\.(\d{1,9}))?S)?)?$/;

  /**
   * @param {unknown} text
   * @param {{signed?: boolean}} [options] `signed`: a leading `-` is allowed (the gap of a relation, `-PT15M`); JSCalendar's `duration` is never negative
   * @returns {Duration.Parts | null} Nothing if it is not a duration, or has no part at all (`P`, `PT`)
   */
  static parse(text, { signed = false } = {}) {
    const found = typeof text === 'string' ? Duration.#PATTERN.exec(text) : null;
    if (!found || (found[1] && !signed) || !/\d/.test(found[0]) || found[0].endsWith('T')) return null;
    const [weeks, days, hours, minutes, seconds] = found.slice(2, 7).map(part => Number(part ?? 0));
    const fraction = found[7] ? Number(found[7].padEnd(3, '0').slice(0, 3)) : 0;
    return { negative: Boolean(found[1]), days: weeks * 7 + days, ms: ((hours * 60 + minutes) * 60 + seconds) * 1000 + fraction };
  }

  /**
   * @param {unknown} text
   * @returns {boolean} Whether it is a duration that JSCalendar's `duration` accepts
   */
  static isValid(text) {
    return Duration.parse(text) !== null;
  }
}
