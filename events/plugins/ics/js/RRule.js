// @ts-check

import { Recurrence } from 'pimpinela-events/Recurrence.js';
import { LocalDateTime } from 'pimpinela-events/LocalDateTime.js';
import { IcsTime } from './IcsTime.js';

/**
 * A JSCalendar `RecurrenceRule` against the value of an iCalendar `RRULE` (or the obsolete `EXRULE`), for the rules `pimpinela-events` understands (`Recurrence.check`) and no others:
 * `FREQ` (`SECONDLY` to `YEARLY`), `INTERVAL`, `COUNT`, `UNTIL`, `BYMONTH`, `BYWEEKNO`, `BYYEARDAY`, `BYMONTHDAY`, `BYDAY` (with `nthOfPeriod`, `2MO`, `-1FR`), `BYHOUR`, `BYMINUTE`,
 * `BYSECOND`, `BYSETPOS` and `WKST`, with `RSCALE=GREGORIAN`. What it does not understand (another `RSCALE`, `SKIP`, a leap month, a part RFC 5545 does not have) is not guessed: `parse` says
 * no and the caller keeps the text of the rule as it is.
 *
 * What changes with the time of the event: `UNTIL` is a LocalDateTime in JSCalendar, in the zone of the event, and iCalendar wants it as the same kind of value as `DTSTART` (RFC 5545, 3.3.10):
 * a date for an all-day event, a UTC time for one with a zone or in UTC, a floating time for one with none. So the zone and whether it is all day go in.
 *
 * @typedef {{zone: string | null, allDay: boolean}} RRule.Context The zone and the kind of `DTSTART` of the event the rule belongs to
 */
export class RRule {
  /** The parts that are a list of whole numbers, in the order they are written (the first three before `BYDAY`) */
  static #LISTS = [['byWeekNo', 'BYWEEKNO'], ['byYearDay', 'BYYEARDAY'], ['byMonthDay', 'BYMONTHDAY'], ['byHour', 'BYHOUR'], ['byMinute', 'BYMINUTE'], ['bySecond', 'BYSECOND'], ['bySetPosition', 'BYSETPOS']];

  /** @param {unknown} value @returns {string} */
  static #upper = value => String(value).toUpperCase();

  /**
   * @param {any} rule A `RecurrenceRule` that `Recurrence.check` accepts
   * @param {RRule.Context} context
   * @returns {string} The value of an `RRULE`: `FREQ=WEEKLY;INTERVAL=2;COUNT=10;BYMONTH=12;BYMONTHDAY=1,-1;BYDAY=MO,2TU;WKST=MO`
   */
  static format(rule, { zone, allDay }) {
    /** @type {string[]} */
    const parts = [`FREQ=${RRule.#upper(rule.frequency)}`];
    if (rule.interval !== undefined) parts.push(`INTERVAL=${rule.interval}`);
    if (rule.count !== undefined) parts.push(`COUNT=${rule.count}`);
    if (rule.until !== undefined) parts.push(`UNTIL=${RRule.#until(rule.until, zone, allDay)}`);
    if (rule.byMonth) parts.push(`BYMONTH=${rule.byMonth.join(',')}`);
    for (const [key, name] of RRule.#LISTS.slice(0, 3)) if (rule[key]) parts.push(`${name}=${rule[key].join(',')}`);
    if (rule.byDay) parts.push(`BYDAY=${rule.byDay.map((/** @type {any} */ day) => `${day.nthOfPeriod ?? ''}${RRule.#upper(day.day)}`).join(',')}`);
    for (const [key, name] of RRule.#LISTS.slice(3)) if (rule[key]) parts.push(`${name}=${rule[key].join(',')}`);
    if (rule.firstDayOfWeek) parts.push(`WKST=${RRule.#upper(rule.firstDayOfWeek)}`);
    return parts.join(';');
  }

  /** @param {string} until A LocalDateTime @param {string | null} zone @param {boolean} allDay @returns {string} */
  static #until(until, zone, allDay) {
    const wall = /** @type {number} */ (LocalDateTime.parse(until));
    if (allDay || zone === null) return IcsTime.format(wall, null, allDay).value;
    return IcsTime.format(IcsTime.wallIn({ wall, zone, allDay: false }, 'Etc/UTC'), 'Etc/UTC').value;
  }

  /**
   * @param {string} text The value of an `RRULE`
   * @param {RRule.Context} context
   * @returns {Record<string, any> | null} The `RecurrenceRule`; nothing if the text is not a rule or has something this package does not understand (`RSCALE` other than Gregorian, `SKIP`,
   *   a leap month, a part that RFC 5545 does not have), because a store would refuse it
   */
  static parse(text, { zone, allDay }) {
    /** @type {Record<string, string>} */
    const parts = {};
    for (const piece of text.trim().split(';')) {
      const equals = piece.indexOf('=');
      if (equals <= 0) return null;
      const key = piece.slice(0, equals).toUpperCase();
      if (Object.hasOwn(parts, key)) return null;
      parts[key] = piece.slice(equals + 1);
    }
    /** @type {Record<string, any>} */
    const rule = { '@type': 'RecurrenceRule', frequency: (parts.FREQ ?? '').toLowerCase() };
    const whole = (/** @type {string} */ value) => (/^[+-]?\d+$/.test(value) ? Number(value) : NaN);
    for (const [key, value] of Object.entries(parts)) {
      if (key === 'FREQ') continue;
      else if (key === 'INTERVAL') rule.interval = whole(value);
      else if (key === 'COUNT') rule.count = whole(value);
      else if (key === 'UNTIL') {
        rule.until = RRule.#readUntil(value, zone, allDay);
        if (rule.until === null) return null;
      } else if (key === 'BYMONTH') rule.byMonth = value.split(',').map(month => String(whole(month)));
      else if (RRule.#LISTS.some(([, name]) => name === key)) rule[/** @type {string} */ (RRule.#LISTS.find(([, name]) => name === key)?.[0])] = value.split(',').map(whole);
      else if (key === 'BYDAY') {
        const days = value.split(',').map(day => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(day));
        if (days.some(day => day === null)) return null;
        rule.byDay = days.map(day => ({ '@type': 'NDay', day: /** @type {string} */ (day?.[2]).toLowerCase(), ...(day?.[1] && { nthOfPeriod: Number(day[1]) }) }));
      } else if (key === 'WKST') rule.firstDayOfWeek = value.toLowerCase();
      else if (key === 'RSCALE' && value.toUpperCase() === 'GREGORIAN') continue;
      else return null;
    }
    // A week start means nothing but in a weekly rule and with a week number, and the rules of this package do not carry it anywhere else
    if (rule.frequency !== 'weekly' && !rule.byWeekNo) delete rule.firstDayOfWeek;
    return Recurrence.check(rule) === null ? rule : null;
  }

  /** @param {string} value @param {string | null} zone @param {boolean} allDay @returns {string | null} The LocalDateTime of an `UNTIL`, in the zone of the event */
  static #readUntil(value, zone, allDay) {
    const read = IcsTime.parse(value);
    if (!read) return null;
    // A date as the end of a rule of times includes the whole day it names
    const wall = read.allDay && !allDay ? read.wall + LocalDateTime.DAY - 1000 : read.wall;
    return LocalDateTime.format(read.allDay ? wall : IcsTime.wallIn(read, zone));
  }
}
