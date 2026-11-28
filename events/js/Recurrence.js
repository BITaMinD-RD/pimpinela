// @ts-check

import { StoreError } from 'pimpinela-core/StoreError.js';
import { LocalDateTime } from './LocalDateTime.js';

/**
 * The times of a recurring event: which wall times its `recurrenceRules` give, less what `excludedRecurrenceRules` and `recurrenceOverrides` take out and plus the keys of
 * `recurrenceOverrides` that the rules do not give (`MODEL.md` 2.5). They are the **recurrence ids**: LocalDateTimes in the zone of the event, before any override moves them. Because
 * they are wall times, an occurrence keeps its hour when the clock changes.
 *
 * Only a subset of the RecurrenceRule of RFC 8984 (4.3.2) is understood, and the rest is refused with its name instead of being guessed (`Recurrence.check` says why a rule is not
 * understood; a store refuses it in `set`, and fails a query that has to expand it with `unsupportedFilter`):
 *
 * - `frequency`: `daily`, `weekly`, `monthly`, `yearly` (not the ones below a day);
 * - `interval`, `count` (the start is the first one and counts; the excluded ones count too), `until` (a LocalDateTime, included), never `count` and `until` together;
 * - `byDay` (`{day: "mo", nthOfPeriod?: 2}`; `nthOfPeriod` only in `monthly`, and in `yearly` together with `byMonth`), `byMonthDay` (also negative, from the end), `byMonth` (`["12"]`):
 *   in a `daily` rule they only let some days through; in a `weekly` one, `byDay` says the days of the week; in a `monthly` or `yearly` one they say the days of the month (both at
 *   once: the days that are in both); a `monthly` or `yearly` rule with none takes the day of the start; a day a month does not have (the 31st) is skipped;
 * - `firstDayOfWeek` in a `weekly` rule (`mo` by default);
 * - `rscale` only `gregorian`, `skip` only `omit`.
 *
 * Not understood: `byYearDay`, `byWeekNo`, `bySetPosition`, `byHour`, `byMinute`, `bySecond`, `hourly`, `minutely`, `secondly`, other calendars.
 */
export class Recurrence {
  /** The days of the week of JSCalendar, in the order of `Date#getUTCDay` */
  static DAYS = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'];

  /** What one query may look at for one event before giving up with `tooManyOccurrences`: periods of a rule, not occurrences */
  static MAX_STEPS = 100000;

  /** What each frequency understands besides what all of them do */
  static #PARTS = /** @type {Record<string, string[]>} */ ({
    daily: ['byDay', 'byMonthDay', 'byMonth'],
    weekly: ['byDay', 'byMonth', 'firstDayOfWeek'],
    monthly: ['byDay', 'byMonthDay', 'byMonth'],
    yearly: ['byDay', 'byMonthDay', 'byMonth']
  });

  static #COMMON = ['@type', 'frequency', 'interval', 'count', 'until', 'rscale', 'skip'];

  /**
   * @param {unknown} rule A `RecurrenceRule`
   * @returns {string | null} Why it is not a rule this store understands, or nothing if it is one
   */
  static check(rule) {
    const whole = (/** @type {unknown} */ n) => typeof n === 'number' && Number.isInteger(n);
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return 'a recurrence rule is an object';
    const r = /** @type {Record<string, any>} */ (rule);
    if (r['@type'] !== undefined && r['@type'] !== 'RecurrenceRule') return '@type must be RecurrenceRule';
    if (!Object.hasOwn(Recurrence.#PARTS, r.frequency)) return `frequency ${JSON.stringify(r.frequency)} is not supported (daily, weekly, monthly and yearly are)`;
    const unknown = Object.keys(r).find(key => !Recurrence.#COMMON.includes(key) && !Recurrence.#PARTS[r.frequency].includes(key));
    if (unknown) return `${unknown} is not supported in a ${r.frequency} rule`;
    if (r.interval !== undefined && !(whole(r.interval) && r.interval >= 1)) return 'interval must be a whole number from 1';
    if (r.count !== undefined && !(whole(r.count) && r.count >= 1)) return 'count must be a whole number from 1';
    if (r.until !== undefined && LocalDateTime.parse(r.until) === null) return 'until must be a LocalDateTime';
    if (r.count !== undefined && r.until !== undefined) return 'count and until cannot both be there';
    if (r.rscale !== undefined && r.rscale !== 'gregorian') return `rscale ${JSON.stringify(r.rscale)} is not supported (gregorian is)`;
    if (r.skip !== undefined && r.skip !== 'omit') return `skip ${JSON.stringify(r.skip)} is not supported (omit is)`;
    if (r.firstDayOfWeek !== undefined && !Recurrence.DAYS.includes(r.firstDayOfWeek)) return 'firstDayOfWeek must be a day: mo, tu, we, th, fr, sa or su';
    if (r.byMonth !== undefined && !(Array.isArray(r.byMonth) && r.byMonth.length && r.byMonth.every((/** @type {unknown} */ m) => typeof m === 'string' && /^([1-9]|1[0-2])$/.test(m)))) {
      return 'byMonth must be a list of months, "1" to "12"';
    }
    if (r.byMonthDay !== undefined && !(Array.isArray(r.byMonthDay) && r.byMonthDay.length && r.byMonthDay.every((/** @type {unknown} */ d) => whole(d) && d !== 0 && Math.abs(/** @type {number} */ (d)) <= 31))) {
      return 'byMonthDay must be a list of days, 1 to 31 or -1 to -31';
    }
    if (r.byDay !== undefined) {
      if (!(Array.isArray(r.byDay) && r.byDay.length && r.byDay.every((/** @type {any} */ n) => n && typeof n === 'object' && Recurrence.DAYS.includes(n.day)))) return 'byDay must be a list of {day}, with the day mo, tu, we, th, fr, sa or su';
      const nth = r.byDay.filter((/** @type {any} */ n) => n.nthOfPeriod !== undefined);
      if (nth.some((/** @type {any} */ n) => !whole(n.nthOfPeriod) || n.nthOfPeriod === 0 || Math.abs(n.nthOfPeriod) > 5)) return 'nthOfPeriod must be a whole number, 1 to 5 or -1 to -5';
      if (nth.length && !['monthly', 'yearly'].includes(r.frequency)) return `nthOfPeriod is not supported in a ${r.frequency} rule`;
      if (nth.length && r.frequency === 'yearly' && r.byMonth === undefined) return 'nthOfPeriod in a yearly rule is only supported with byMonth';
    }
    if (r.frequency === 'yearly' && r.byDay !== undefined && r.byMonth === undefined) return 'byDay in a yearly rule is only supported with byMonth';
    return null;
  }

  /**
   * @param {any} event
   * @returns {boolean} Whether it has more than one time: it has rules, or overrides that give other times
   */
  static isRecurring(event) {
    return Boolean(event.recurrenceRules?.length || Object.keys(event.recurrenceOverrides ?? {}).length);
  }

  /**
   * @param {any} event
   * @returns {boolean} Whether some rule of it never ends (no `count` and no `until`), so that it has times as late as one wants
   */
  static isUnbounded(event) {
    return (event.recurrenceRules ?? []).some((/** @type {any} */ rule) => rule.count === undefined && rule.until === undefined);
  }

  /**
   * @param {any} event With a `start`
   * @param {object} [window] Which times are wanted, as wall times in the zone of the event. A time outside it that the rules give may be left out, but a key of `recurrenceOverrides` is
   *   always there, because an override may move it anywhere
   * @param {number} [window.from]
   * @param {number} [window.to]
   * @param {number} [window.steps] How many periods of a rule it may go through
   * @returns {string[]} The recurrence ids, in time order, each once, without the excluded ones
   * @throws {StoreError} `unsupportedFilter` for a rule that is not understood; `tooManyOccurrences` if the window is too open or too wide to be gone through
   */
  static ids(event, { from = -Infinity, to = Infinity, steps = Recurrence.MAX_STEPS } = {}) {
    const start = LocalDateTime.parse(event.start);
    if (start === null) throw new StoreError('invalidArguments', 'the event has no readable start');
    const overrides = event.recurrenceOverrides ?? {};
    /** @type {Set<number>} */
    const excluded = new Set();
    /** @type {Set<number>} */
    const given = new Set();
    for (const [key, patch] of Object.entries(overrides)) {
      const wall = LocalDateTime.parse(key);
      if (wall !== null) (patch?.excluded === true ? excluded : given).add(wall);
    }
    const rules = (/** @type {any[]} */ (event.recurrenceRules ?? []));
    for (const rule of /** @type {any[]} */ (event.excludedRecurrenceRules ?? [])) for (const wall of Recurrence.#walk(rule, start, from, to, steps, true)) excluded.add(wall);
    /** @type {Set<number>} */
    const times = new Set(given);
    if (!rules.length && start >= from && start <= to) times.add(start);
    for (const rule of rules) for (const wall of Recurrence.#walk(rule, start, from, to, steps)) times.add(wall);
    return [...times].filter(wall => !excluded.has(wall)).sort((a, b) => a - b).map(LocalDateTime.format);
  }

  /** @param {number} day @returns {number} 0 for Sunday */
  static #weekday(day) {
    return ((day % 7) + 11) % 7;
  }

  /** @param {number} year @param {number} month 1 to 12 @param {number} day @returns {number} Days since 1970-01-01 */
  static #ordinal(year, month, day) {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    return Math.round(date.getTime() / LocalDateTime.DAY);
  }

  /** @param {number} day @returns {{year: number, month: number, day: number}} */
  static #civil(day) {
    const date = new Date(day * LocalDateTime.DAY);
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
  }

  /** @param {number} year @param {number} month @returns {number} How many days the month has */
  static #size(year, month) {
    return Recurrence.#ordinal(year, month + 1, 1) - Recurrence.#ordinal(year, month, 1);
  }

  /** @param {number[]} byMonthDay @param {number} day @param {number} size @returns {boolean} Whether the day of the month is one of those, the negative ones counting from the end */
  static #isMonthDay(byMonthDay, day, size) {
    return byMonthDay.some(d => (d > 0 ? d === day : size + 1 + d === day));
  }

  /**
   * @param {any} rule
   * @param {number} year
   * @param {number} month
   * @param {number} startDay The day of the month of the start, for a rule that says no day
   * @returns {number[]} The days of that month, in order, as days since 1970
   */
  static #monthDays(rule, year, month, startDay) {
    const size = Recurrence.#size(year, month);
    /** @type {number[]} */
    const days = [];
    for (let day = 1; day <= size; day++) {
      const ordinal = Recurrence.#ordinal(year, month, day);
      const byMonthDay = rule.byMonthDay ? Recurrence.#isMonthDay(rule.byMonthDay, day, size) : null;
      const byDay = rule.byDay ? rule.byDay.some((/** @type {any} */ n) => n.day === Recurrence.DAYS[Recurrence.#weekday(ordinal)]
        && (n.nthOfPeriod === undefined || (n.nthOfPeriod > 0 ? n.nthOfPeriod === Math.floor((day - 1) / 7) + 1 : n.nthOfPeriod === -(Math.floor((size - day) / 7) + 1)))) : null;
      const wanted = byMonthDay === null && byDay === null ? day === startDay : byMonthDay !== false && byDay !== false;
      if (wanted) days.push(ordinal);
    }
    return days;
  }

  /**
   * The wall times a rule gives, in order, the start first and always, as RFC 5545 says (a rule that takes times out has no start of its own: only what it matches).
   *
   * @param {any} rule
   * @param {number} start
   * @param {number} from
   * @param {number} to
   * @param {number} steps
   * @param {boolean} [exclusion] The rule is one of `excludedRecurrenceRules`
   * @returns {Generator<number>}
   */
  static *#walk(rule, start, from, to, steps, exclusion = false) {
    const why = Recurrence.check(rule);
    if (why) throw new StoreError('unsupportedFilter', `recurrence rule: ${why}`);
    const { frequency, count, interval = 1 } = rule;
    const until = rule.until === undefined ? Infinity : /** @type {number} */ (LocalDateTime.parse(rule.until));
    const timeOfDay = ((start % LocalDateTime.DAY) + LocalDateTime.DAY) % LocalDateTime.DAY;
    const startDay = Math.floor(start / LocalDateTime.DAY);
    const first = Recurrence.#civil(startDay);
    const months = rule.byMonth?.map(Number);
    const firstWeekday = Recurrence.DAYS.indexOf(rule.firstDayOfWeek ?? 'mo');
    const weekStart = startDay - ((Recurrence.#weekday(startDay) - firstWeekday + 7) % 7);
    const fromDay = Number.isFinite(from) ? Math.floor(from / LocalDateTime.DAY) : -Infinity;
    const fromCivil = Number.isFinite(fromDay) ? Recurrence.#civil(fromDay) : null;

    // Without a count, the periods before the window are not walked (one before, to be safe)
    const skip = (/** @type {number} */ periods) => (count === undefined && Number.isFinite(periods) ? Math.max(0, Math.floor(periods / interval) - 1) : 0);
    const k0 = {
      daily: skip(fromDay - startDay),
      weekly: skip(Math.floor((fromDay - weekStart) / 7)),
      monthly: fromCivil ? skip((fromCivil.year - first.year) * 12 + fromCivil.month - first.month) : 0,
      yearly: fromCivil ? skip(fromCivil.year - first.year) : 0
    }[/** @type {'daily'} */ (frequency)];

    /** @param {number} k @returns {number[]} The days, as days since 1970, that period `k` gives */
    const period = k => {
      if (frequency === 'daily') return [startDay + k * interval];
      if (frequency === 'weekly') {
        const week = weekStart + 7 * interval * k;
        const days = (rule.byDay ?? [{ day: Recurrence.DAYS[Recurrence.#weekday(startDay)] }]).map((/** @type {any} */ n) => week + ((Recurrence.DAYS.indexOf(n.day) - firstWeekday + 7) % 7));
        return days.sort((/** @type {number} */ a, /** @type {number} */ b) => a - b);
      }
      if (frequency === 'monthly') {
        const index = first.year * 12 + first.month - 1 + k * interval;
        return Recurrence.#monthDays(rule, Math.floor(index / 12), (index % 12) + 1, first.day);
      }
      const year = first.year + k * interval;
      return [...(months ?? [first.month])].sort((/** @type {number} */ a, /** @type {number} */ b) => a - b).flatMap((/** @type {number} */ month) => Recurrence.#monthDays(rule, year, month, first.day));
    };

    let produced = 0;
    if (!exclusion) {
      if (start >= from && start <= to && start <= until) yield start;
      produced++;
      if (count !== undefined && produced >= count) return;
    }
    for (let k = k0, looked = 0; ; k++, looked++) {
      if (looked > steps) throw new StoreError('tooManyOccurrences', 'the rule has to be gone through for too long: give a narrower stretch');
      for (const day of period(k)) {
        const wall = day * LocalDateTime.DAY + timeOfDay;
        // The limits of the rule that are not what it repeats on
        if (months && frequency !== 'yearly' && !months.includes(Recurrence.#civil(day).month)) continue;
        if (frequency === 'daily' && rule.byDay && !rule.byDay.some((/** @type {any} */ n) => n.day === Recurrence.DAYS[Recurrence.#weekday(day)])) continue;
        if (frequency === 'daily' && rule.byMonthDay) {
          const { year, month, day: dayOfMonth } = Recurrence.#civil(day);
          if (!Recurrence.#isMonthDay(rule.byMonthDay, dayOfMonth, Recurrence.#size(year, month))) continue;
        }
        if (exclusion ? wall < start : wall <= start) continue;
        if (wall > until || wall > to) return;
        produced++;
        if (wall >= from) yield wall;
        if (count !== undefined && produced >= count) return;
      }
    }
  }
}
