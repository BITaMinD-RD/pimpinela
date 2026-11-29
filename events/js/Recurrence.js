// @ts-check

import { StoreError } from 'pimpinela-core/StoreError.js';
import { LocalDateTime } from './LocalDateTime.js';

/**
 * The times of a recurring event: which wall times its `recurrenceRules` give, less what `excludedRecurrenceRules` and `recurrenceOverrides` take out and plus the keys of
 * `recurrenceOverrides` that the rules do not give (`MODEL.md` 2.5). They are the **recurrence ids**: LocalDateTimes in the zone of the event, before any override moves them. Because
 * they are wall times, an occurrence keeps its hour when the clock changes, and the steps of `hourly`, `minutely` and `secondly` are plain arithmetic on the wall (a local time that a
 * zone does not have, in the hour that goes forward, is still given here: it is the zone that places it).
 *
 * The RecurrenceRule of RFC 8984 (4.3.2) is understood as RFC 5545 (3.3.10) gives it, for the Gregorian calendar. What is not understood is refused with its name instead of being guessed
 * (`Recurrence.check` says why a rule is not understood; a store refuses it in `set`, and fails a query that has to expand it with `unsupportedFilter`):
 *
 * - `frequency`: `yearly`, `monthly`, `weekly`, `daily`, `hourly`, `minutely`, `secondly`;
 * - `interval`, `count` (the start is the first one and counts; the excluded ones count too), `until` (a LocalDateTime, included), never `count` and `until` together;
 * - `byMonth` (`["12"]`), `byWeekNo` (also negative, from the end), `byYearDay` (also negative), `byMonthDay` (also negative), `byDay` (`{day: "mo", nthOfPeriod?: 2}`), `byHour`,
 *   `byMinute`, `bySecond` (60 is accepted and never matches: a wall time has no leap second), `bySetPosition` (also negative);
 * - `firstDayOfWeek` (`mo` by default): where a week starts, for `weekly` and for `byWeekNo`.
 *
 * Each part expands or limits as the table of RFC 5545 says: a part that is finer than the frequency (`byHour` in a `daily` rule, `byMonth` in a `yearly` one...) expands the period into
 * more times, and one that is coarser or the same (`byMonth` in a `daily` rule, `byHour` in an `hourly` one...) lets only some through. The day parts are all limits on the days that the
 * period has (a day that a month does not have, the 31st or the 29th of February, is skipped, not moved); when none of `byDay`, `byMonthDay`, `byYearDay` or `byWeekNo` says which day
 * (in `weekly`, `monthly` and `yearly`), the day comes from the start (its weekday, its day of the month, its month and day), and so does a time part that is not given (the hour of
 * the start for `daily` and longer, its minute for `hourly` and longer...). `nthOfPeriod` is the nth weekday of the month in a `monthly` rule and in a `yearly` one with `byMonth`,
 * of the year in a `yearly` one without, and is not understood anywhere else, nor with `byWeekNo`. `bySetPosition` picks times of the set that each period gives (all of its parts
 * applied, those before the start still in it), before `count` and `until` are looked at. `byYearDay` and `byWeekNo` in a rule that is not `yearly`, which RFC 5545 forbids, only
 * limit.
 *
 * Not understood: `rscale` other than `gregorian`, `skip` other than `omit` (so a month that is a leap month, `"6L"`, either), and what the RFC does not have.
 */
export class Recurrence {
  /** The days of the week of JSCalendar, in the order of `Date#getUTCDay` */
  static DAYS = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'];

  /** What one query may look at for one event before giving up with `tooManyOccurrences`: periods of a rule, not occurrences */
  static MAX_STEPS = 100000;

  static FREQUENCIES = ['yearly', 'monthly', 'weekly', 'daily', 'hourly', 'minutely', 'secondly'];

  static #KEYS = ['@type', 'frequency', 'interval', 'count', 'until', 'rscale', 'skip', 'firstDayOfWeek', 'byDay', 'byMonthDay', 'byMonth', 'byYearDay', 'byWeekNo', 'byHour', 'byMinute', 'bySecond',
    'bySetPosition'];

  static #HOUR = 3600000;
  static #MINUTE = 60000;
  /** The last wall time that a LocalDateTime can say (9999-12-31T23:59:59.999) */
  static #LAST = 253402300799999;

  /**
   * @param {unknown} rule A `RecurrenceRule`
   * @returns {string | null} Why it is not a rule this store understands, or nothing if it is one
   */
  static check(rule) {
    const whole = (/** @type {unknown} */ n) => typeof n === 'number' && Number.isInteger(n);
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return 'a recurrence rule is an object';
    const r = /** @type {Record<string, any>} */ (rule);
    if (r['@type'] !== undefined && r['@type'] !== 'RecurrenceRule') return '@type must be RecurrenceRule';
    if (!Recurrence.FREQUENCIES.includes(r.frequency)) return `frequency ${JSON.stringify(r.frequency)} is not supported (${Recurrence.FREQUENCIES.join(', ')} are)`;
    const unknown = Object.keys(r).find(key => !Recurrence.#KEYS.includes(key));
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
    /** @type {[string, number, number, boolean, string][]} */
    const lists = [
      ['byMonthDay', 1, 31, true, 'days, 1 to 31 or -1 to -31'], ['byYearDay', 1, 366, true, 'days, 1 to 366 or -1 to -366'], ['byWeekNo', 1, 53, true, 'weeks, 1 to 53 or -1 to -53'],
      ['bySetPosition', 1, 366, true, 'positions, 1 to 366 or -1 to -366'], ['byHour', 0, 23, false, 'hours, 0 to 23'], ['byMinute', 0, 59, false, 'minutes, 0 to 59'], ['bySecond', 0, 60, false, 'seconds, 0 to 60']
    ];
    for (const [name, min, max, signed, what] of lists) {
      const list = r[name];
      if (list === undefined) continue;
      if (!(Array.isArray(list) && list.length && list.every((/** @type {unknown} */ n) => whole(n) && (signed ? n !== 0 && Math.abs(/** @type {number} */ (n)) <= max : /** @type {number} */ (n) >= min && /** @type {number} */ (n) <= max)))) {
        return `${name} must be a list of ${what}`;
      }
    }
    if (r.byDay !== undefined) {
      if (!(Array.isArray(r.byDay) && r.byDay.length && r.byDay.every((/** @type {any} */ n) => n && typeof n === 'object' && Recurrence.DAYS.includes(n.day)))) return 'byDay must be a list of {day}, with the day mo, tu, we, th, fr, sa or su';
      const nth = r.byDay.filter((/** @type {any} */ n) => n.nthOfPeriod !== undefined);
      const ofYear = r.frequency === 'yearly' && r.byMonth === undefined;
      const most = ofYear ? 53 : 5;
      if (nth.some((/** @type {any} */ n) => !whole(n.nthOfPeriod) || n.nthOfPeriod === 0 || Math.abs(n.nthOfPeriod) > most)) return `nthOfPeriod must be a whole number, 1 to ${most} or -1 to -${most}`;
      if (nth.length && !['monthly', 'yearly'].includes(r.frequency)) return `nthOfPeriod is not supported in a ${r.frequency} rule`;
      if (nth.length && r.byWeekNo !== undefined) return 'nthOfPeriod is not supported with byWeekNo';
    }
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


  // ------------------------------------------------------------------------------------------------------------------------------------------------------ calendar arithmetic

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

  /** @param {number} n @param {number} by @returns {number} The remainder, never negative */
  static #mod(n, by) {
    return ((n % by) + by) % by;
  }

  /** @param {number} year @param {number} wkst The first day of the week, 0 for Sunday @returns {number} The first day of week 1 of the year: the first week with four days in the year */
  static #weekYearStart(year, wkst) {
    const first = Recurrence.#ordinal(year, 1, 1);
    const before = (Recurrence.#weekday(first) - wkst + 7) % 7;
    return before <= 3 ? first - before : first + 7 - before;
  }

  /** @param {number} day @param {number} wkst @returns {{week: number, weeks: number}} The week of the year the day is in (it may be of the year before or after) and how many weeks that year has */
  static #weekOf(day, wkst) {
    let year = Recurrence.#civil(day).year;
    if (day >= Recurrence.#weekYearStart(year + 1, wkst)) year++;
    else if (day < Recurrence.#weekYearStart(year, wkst)) year--;
    const start = Recurrence.#weekYearStart(year, wkst);
    return { week: Math.floor((day - start) / 7) + 1, weeks: (Recurrence.#weekYearStart(year + 1, wkst) - start) / 7 };
  }

  // ------------------------------------------------------------------------------------------------------------------------------------------------------ a rule, ready to walk

  /**
   * What a rule says, read once for a start: the lists sorted, the days it leaves to the start filled in, the time of the start for the parts it does not give.
   *
   * @param {any} rule
   * @param {number} start
   */
  static #compile(rule, start) {
    const { frequency, interval = 1 } = rule;
    const startDay = Math.floor(start / LocalDateTime.DAY);
    const first = Recurrence.#civil(startDay);
    const inDay = Recurrence.#mod(start, LocalDateTime.DAY);
    const sorted = (/** @type {number[] | undefined} */ list) => (list ? [...new Set(list)].sort((a, b) => a - b) : null);
    const wkst = Recurrence.DAYS.indexOf(rule.firstDayOfWeek ?? 'mo');
    /** @type {{weekday: number, nth?: number}[] | null} */
    let byDay = rule.byDay ? rule.byDay.map((/** @type {any} */ n) => ({ weekday: Recurrence.DAYS.indexOf(n.day), nth: n.nthOfPeriod })) : null;
    /** @type {number[] | null} */
    let monthDays = rule.byMonthDay ?? null;
    let months = sorted(rule.byMonth?.map(Number));
    // The day that the start gives to what does not say it (RFC 5545 3.3.10: what is not in the rule comes from DTSTART)
    if (!byDay && !monthDays) {
      if (frequency === 'weekly') byDay = [{ weekday: Recurrence.#weekday(startDay) }];
      else if (frequency === 'monthly') monthDays = [first.day];
      else if (frequency === 'yearly' && !rule.byYearDay) {
        if (rule.byWeekNo) byDay = [{ weekday: Recurrence.#weekday(startDay) }];
        else {
          monthDays = [first.day];
          months ??= [first.month];
        }
      }
    }
    return {
      frequency, interval, wkst, byDay, monthDays, months,
      yearDays: /** @type {number[] | null} */ (rule.byYearDay ?? null),
      weekNos: /** @type {number[] | null} */ (rule.byWeekNo ?? null),
      hours: sorted(rule.byHour),
      minutes: sorted(rule.byMinute),
      seconds: sorted(rule.bySecond),
      setPositions: /** @type {number[] | null} */ (rule.bySetPosition ?? null),
      /** Where the nth weekday counts from: the month, or the year in a yearly rule that says no month */
      nthOfYear: frequency === 'yearly' && !rule.byMonth,
      startDay, first, weekStart: startDay - ((Recurrence.#weekday(startDay) - wkst + 7) % 7),
      startHour: Math.floor(inDay / Recurrence.#HOUR), startMinute: Math.floor((inDay % Recurrence.#HOUR) / Recurrence.#MINUTE), startSecond: Math.floor((inDay % Recurrence.#MINUTE) / 1000),
      startMilli: inDay % 1000
    };
  }

  /** @typedef {ReturnType<typeof Recurrence.#compile>} Recurrence.Compiled */

  /**
   * @param {Recurrence.Compiled} c
   * @param {number} day Days since 1970
   * @returns {boolean} Whether the day passes every part of the rule that is about days (each of them either gave the day or limits it: the result is the same)
   */
  static #dayMatches(c, day) {
    const { year, month, day: ofMonth } = Recurrence.#civil(day);
    if (c.months && !c.months.includes(month)) return false;
    const size = c.monthDays || c.byDay ? Recurrence.#size(year, month) : 0;
    if (c.monthDays && !c.monthDays.some(d => (d > 0 ? d === ofMonth : size + 1 + d === ofMonth))) return false;
    const yearStart = c.yearDays || (c.byDay && c.nthOfYear) ? Recurrence.#ordinal(year, 1, 1) : 0;
    const ofYear = day - yearStart + 1;
    const yearSize = c.yearDays || (c.byDay && c.nthOfYear) ? Recurrence.#ordinal(year + 1, 1, 1) - yearStart : 0;
    if (c.yearDays && !c.yearDays.some(d => (d > 0 ? d === ofYear : yearSize + 1 + d === ofYear))) return false;
    if (c.weekNos) {
      const { week, weeks } = Recurrence.#weekOf(day, c.wkst);
      if (!c.weekNos.some(n => (n > 0 ? n === week : weeks + 1 + n === week))) return false;
    }
    if (c.byDay) {
      const weekday = Recurrence.#weekday(day);
      const [at, total] = c.nthOfYear ? [ofYear, yearSize] : [ofMonth, size];
      if (!c.byDay.some(n => n.weekday === weekday && (n.nth === undefined || (n.nth > 0 ? n.nth === Math.floor((at - 1) / 7) + 1 : n.nth === -(Math.floor((total - at) / 7) + 1))))) return false;
    }
    return true;
  }

  /** @param {number[]} walls Sorted @param {number[] | null} positions The 1-based positions to keep, negative from the end @returns {number[]} */
  static #atPositions(walls, positions) {
    if (!positions) return walls;
    const keep = new Set(positions.map(p => (p > 0 ? p - 1 : walls.length + p)).filter(i => i >= 0 && i < walls.length));
    return walls.filter((_, i) => keep.has(i));
  }

  /**
   * One period of a rule: what the rule gives in it, in order, and where the walk goes next. The period `k` is `k * interval` periods after the one of the start; a sub-daily period
   * that the limits of its day or hour leave empty skips to the first period after that day or hour, so that a rare limit does not cost a step for each second.
   *
   * @param {Recurrence.Compiled} c
   * @param {number} k
   * @returns {{first: number, walls: number[], next: number}} `first`: the earliest time the period may have (`Infinity` after the year 9999); `walls`: the times, with `bySetPosition` applied
   */
  static #period(c, k) {
    const DAY = LocalDateTime.DAY;
    const { frequency, interval } = c;
    if (['hourly', 'minutely', 'secondly'].includes(frequency)) {
      const unit = { hourly: Recurrence.#HOUR, minutely: Recurrence.#MINUTE, secondly: 1000 }[/** @type {'hourly'} */ (frequency)];
      const step = unit * interval;
      const startOfUnit = Math.floor((c.startDay * DAY + c.startHour * Recurrence.#HOUR + c.startMinute * Recurrence.#MINUTE + c.startSecond * 1000) / unit) * unit;
      const at = startOfUnit + k * step;
      if (at > Recurrence.#LAST) return { first: Infinity, walls: [], next: k + 1 };
      const jump = (/** @type {number} */ to) => ({ first: at, walls: [], next: Math.max(k + 1, Math.ceil((to - startOfUnit) / step)) });
      const day = Math.floor(at / DAY);
      if (!Recurrence.#dayMatches(c, day)) return jump((day + 1) * DAY);
      const inDay = at - day * DAY;
      const hour = Math.floor(inDay / Recurrence.#HOUR);
      const minute = Math.floor((inDay % Recurrence.#HOUR) / Recurrence.#MINUTE);
      const none = { first: at, walls: /** @type {number[]} */ ([]), next: k + 1 };
      if (c.hours && !c.hours.includes(hour)) return frequency === 'hourly' ? none : jump(at - (inDay % Recurrence.#HOUR) + Recurrence.#HOUR);
      if (frequency !== 'hourly' && c.minutes && !c.minutes.includes(minute)) return frequency === 'minutely' ? none : jump(at - (inDay % Recurrence.#MINUTE) + Recurrence.#MINUTE);
      const second = Math.floor((inDay % Recurrence.#MINUTE) / 1000);
      if (frequency === 'secondly' && c.seconds && !c.seconds.includes(second)) return none;
      // What the period expands to: the minutes and seconds inside an hour, the seconds inside a minute, the second itself
      const minutes = frequency === 'hourly' ? (c.minutes ?? [c.startMinute]) : [0];
      const seconds = frequency === 'secondly' ? [0] : (c.seconds ?? [c.startSecond]).filter(s => s < 60);
      const walls = minutes.flatMap(m => seconds.map(s => at + m * Recurrence.#MINUTE + s * 1000 + c.startMilli));
      return { first: at, walls: Recurrence.#atPositions(walls, c.setPositions), next: k + 1 };
    }

    /** @type {number} */
    let from;
    /** @type {number} */
    let to;
    if (frequency === 'daily') from = to = c.startDay + k * interval;
    else if (frequency === 'weekly') [from, to] = [c.weekStart + 7 * interval * k, c.weekStart + 7 * interval * k + 6];
    else if (frequency === 'monthly') {
      const index = c.first.year * 12 + c.first.month - 1 + k * interval;
      const [year, month] = [Math.floor(index / 12), (index % 12) + 1];
      if (year > 10000) return { first: Infinity, walls: [], next: k + 1 };
      from = Recurrence.#ordinal(year, month, 1);
      to = from + Recurrence.#size(year, month) - 1;
    } else {
      const year = c.first.year + k * interval;
      if (year > 10000) return { first: Infinity, walls: [], next: k + 1 };
      // The weeks of a year, when it is told by them, may begin in the year before and end in the year after
      [from, to] = c.weekNos ? [Recurrence.#weekYearStart(year, c.wkst), Recurrence.#weekYearStart(year + 1, c.wkst) - 1] : [Recurrence.#ordinal(year, 1, 1), Recurrence.#ordinal(year + 1, 1, 1) - 1];
    }
    const times = (c.hours ?? [c.startHour]).flatMap(h => (c.minutes ?? [c.startMinute]).flatMap(m => (c.seconds ?? [c.startSecond]).filter(s => s < 60)
      .map(s => h * Recurrence.#HOUR + m * Recurrence.#MINUTE + s * 1000 + c.startMilli)));
    /** @type {number[]} */
    const walls = [];
    for (let day = from; day <= to; day++) if (Recurrence.#dayMatches(c, day)) for (const time of times) walls.push(day * DAY + time);
    return { first: from * DAY, walls: Recurrence.#atPositions(walls, c.setPositions), next: k + 1 };
  }

  /**
   * @param {Recurrence.Compiled} c
   * @param {number} start
   * @param {number} from The window, which only matters when it is known that the periods before it give nothing that counts (no `count`)
   * @returns {number} The first period to look at: one before the one that has `from`, to be safe
   */
  static #firstPeriod(c, start, from) {
    if (!Number.isFinite(from)) return 0;
    const DAY = LocalDateTime.DAY;
    const fromDay = Math.floor(from / DAY);
    const { year, month } = Recurrence.#civil(fromDay);
    const periods = {
      yearly: year - c.first.year,
      monthly: (year - c.first.year) * 12 + month - c.first.month,
      weekly: Math.floor((fromDay - c.weekStart) / 7),
      daily: fromDay - c.startDay,
      hourly: Math.floor((from - start) / Recurrence.#HOUR),
      minutely: Math.floor((from - start) / Recurrence.#MINUTE),
      secondly: Math.floor((from - start) / 1000)
    }[/** @type {'daily'} */ (c.frequency)];
    return Math.max(0, Math.floor(periods / c.interval) - 1);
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
    const { count } = rule;
    const until = rule.until === undefined ? Infinity : /** @type {number} */ (LocalDateTime.parse(rule.until));
    const bound = Math.min(until, to);
    const c = Recurrence.#compile(rule, start);

    let produced = 0;
    if (!exclusion) {
      if (start >= from && start <= to && start <= until) yield start;
      produced++;
      if (count !== undefined && produced >= count) return;
    }
    // Without a count, the periods before the window are not walked
    let k = count === undefined ? Recurrence.#firstPeriod(c, start, from) : 0;
    for (let looked = 0; ; looked++) {
      if (looked > steps) throw new StoreError('tooManyOccurrences', 'the rule has to be gone through for too long: give a narrower stretch');
      const period = Recurrence.#period(c, k);
      if (period.first > bound) {
        if (period.first > Recurrence.#LAST && bound === Infinity) throw new StoreError('tooManyOccurrences', 'the rule has no end before the year 9999: give a narrower stretch');
        return;
      }
      for (const wall of period.walls) {
        if (exclusion ? wall < start : wall <= start) continue;
        if (wall > until || wall > to) return;
        produced++;
        if (wall >= from) yield wall;
        if (count !== undefined && produced >= count) return;
      }
      k = period.next;
    }
  }
}
