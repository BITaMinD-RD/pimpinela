// @ts-check

import { LocalDateTime } from 'pimpinela-events/LocalDateTime.js';
import { Duration } from 'pimpinela-events/Duration.js';
import { Zone } from 'pimpinela-events/Zone.js';

/**
 * The times of iCalendar (RFC 5545, 3.3.4 and 3.3.5) against those of JSCalendar, as the plugin maps them:
 *
 * | JSCalendar (`start` as a wall time, `timeZone`) | iCalendar |
 * |---|---|
 * | a zone of the platform (`Europe/Madrid`) | `DTSTART;TZID=Europe/Madrid:20261230T090000` |
 * | `Etc/UTC` (or `UTC`), RFC 8984's way of a UTC time | `DTSTART:20261230T090000Z` |
 * | `null`, zoneless | `DTSTART:20261230T090000` ("floating") |
 * | `showWithoutTime` (the zone does not count) | `DTSTART;VALUE=DATE:20261230` |
 *
 * Everything inside the plugin is a wall time in milliseconds (`LocalDateTime`) with the zone beside it. What is read is `{wall, zone, allDay}`, with `zone` `Etc/UTC` for a `Z`, `null`
 * for a floating time and for a date, and a name the platform knows for a `TZID`.
 *
 * @typedef {{wall: number, zone: string | null, allDay: boolean, tzid?: string}} IcsTime.Read `tzid`: the `TZID` that no zone of the platform could be found for (the time is read as floating)
 */
export class IcsTime {
  /** The zones written and read as a UTC time: RFC 8984 says `Etc/UTC`; `UTC` is accepted too */
  static UTC = ['Etc/UTC', 'UTC'];

  /**
   * Names calendar applications give to a zone that are not IANA's, for the ones that are found in files from Outlook and Exchange. An approximation by the rules in force (an
   * `Europe/Berlin` is a `W. Europe Standard Time` in Madrid too), used only when the `TZID` is not a name the platform knows.
   */
  static ALIASES = /** @type {Record<string, string>} */ ({
    'UTC': 'Etc/UTC', 'GMT Standard Time': 'Europe/London', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris',
    'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw', 'E. Europe Standard Time': 'Europe/Chisinau',
    'FLE Standard Time': 'Europe/Kiev', 'GTB Standard Time': 'Europe/Bucharest', 'Russian Standard Time': 'Europe/Moscow',
    'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver',
    'Pacific Standard Time': 'America/Los_Angeles', 'India Standard Time': 'Asia/Kolkata', 'China Standard Time': 'Asia/Shanghai', 'Tokyo Standard Time': 'Asia/Tokyo',
    'AUS Eastern Standard Time': 'Australia/Sydney'
  });

  /** @param {string} zone @returns {boolean} Whether the zone is UTC, which is written with a `Z` */
  static isUtc(zone) {
    return IcsTime.UTC.includes(zone);
  }

  /**
   * @param {string} tzid The `TZID` of a time
   * @param {string} [location] The `X-LIC-LOCATION` of the `VTIMEZONE` of that name, if the file has one
   * @returns {string | null} The zone of the platform it stands for: the name itself; or the name without the prefix some producers put before it
   *   (`/mozilla.org/20050126_1/Europe/Madrid`); or the location of its `VTIMEZONE`; or the alias table; nothing if none is known
   */
  static zoneOf(tzid, location) {
    const parts = tzid.replace(/^\//, '').split('/');
    const candidates = [tzid, ...parts.map((_, i) => parts.slice(i).join('/')), ...(location ? [location] : []), IcsTime.ALIASES[tzid]];
    return candidates.find(name => name && Zone.isKnown(name)) ?? null;
  }

  /** @param {number} wall @returns {string} `20261230T090000`, with no fraction */
  static compact(wall) {
    return LocalDateTime.format(wall).slice(0, 19).replace(/[-:]/g, '');
  }

  /**
   * @param {number} wall
   * @param {string | null} zone
   * @param {boolean} [allDay]
   * @returns {{value: string, params: Record<string, string>}} The value and the parameters of a `DTSTART`, `DTEND`, `RECURRENCE-ID`, `EXDATE` or `RDATE` with that time
   */
  static format(wall, zone, allDay = false) {
    const text = IcsTime.compact(wall);
    if (allDay) return { value: text.slice(0, 8), params: { VALUE: 'DATE' } };
    if (zone === null) return { value: text, params: {} };
    return IcsTime.isUtc(zone) ? { value: `${text}Z`, params: {} } : { value: text, params: { TZID: zone } };
  }

  /**
   * @param {string} instant A UTCDateTime of JSCalendar, `2026-12-01T10:00:00Z`
   * @returns {string | null} `20261201T100000Z`
   */
  static formatUtc(instant) {
    const wall = LocalDateTime.parseUtc(instant);
    return wall === null ? null : `${IcsTime.compact(wall)}Z`;
  }

  /**
   * @param {string} value `20261201T100000Z`
   * @returns {string | null} `2026-12-01T10:00:00Z`
   */
  static parseUtc(value) {
    const found = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value.trim());
    if (!found) return null;
    const text = `${found[1]}-${found[2]}-${found[3]}T${found[4]}:${found[5]}:${found[6]}Z`;
    return LocalDateTime.parseUtc(text) === null ? null : text;
  }

  /**
   * @param {string} value `20261230T090000`, `20261230T090000Z` or `20261230`
   * @param {Record<string, string>} [params] The parameters of the property: `TZID`, `VALUE`
   * @param {(tzid: string) => string | null} [resolve] The zone of a `TZID`; `IcsTime.zoneOf` by default
   * @returns {IcsTime.Read | null} Nothing if it is not a time of the calendar
   */
  static parse(value, params = {}, resolve = IcsTime.zoneOf) {
    const found = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(value.trim());
    if (!found) return null;
    const allDay = found[4] === undefined;
    const wall = LocalDateTime.parse(`${found[1]}-${found[2]}-${found[3]}T${found[4] ?? '00'}:${found[5] ?? '00'}:${found[6] ?? '00'}`);
    if (wall === null) return null;
    if (allDay) return { wall, zone: null, allDay };
    if (found[7]) return { wall, zone: 'Etc/UTC', allDay };
    if (params.TZID === undefined) return { wall, zone: null, allDay };
    const zone = resolve(params.TZID);
    return zone === null ? { wall, zone: null, allDay, tzid: params.TZID } : { wall, zone, allDay };
  }

  /**
   * @param {IcsTime.Read} time
   * @param {string | null} zone The zone of the event it is to be told in
   * @returns {number} The wall time of that time in that zone: the same if it is already there (or if either is floating, which has no other reading), else through the instant
   */
  static wallIn(time, zone) {
    if (time.allDay || time.zone === null || zone === null || time.zone === zone) return time.wall;
    const instant = IcsTime.isUtc(time.zone) ? time.wall : Zone.toInstant(time.zone, time.wall);
    return IcsTime.isUtc(zone) ? instant : Zone.toWall(zone, instant);
  }

  /** @param {{days: number, ms: number}} parts @returns {string} `P1DT2H30M`, `PT90M` as `PT1H30M`, nothing at all as `PT0S`; the weeks are days */
  static durationText({ days, ms }) {
    const [hours, minutes, seconds] = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, (ms % 60000) / 1000];
    const time = `${hours ? `${hours}H` : ''}${minutes ? `${minutes}M` : ''}${seconds ? `${seconds}S` : ''}`;
    return days || time ? `P${days ? `${days}D` : ''}${time ? `T${time}` : ''}` : 'PT0S';
  }

  /**
   * @param {number} wall The start
   * @param {string | null} zone
   * @param {string} duration A JSCalendar duration: days are nominal (the same hour that many days later) and the rest is exact
   * @returns {number | null} The wall time at the end, in the same zone; nothing if the duration is not one
   */
  static end(wall, zone, duration) {
    const parts = Duration.parse(duration);
    if (!parts) return null;
    const later = wall + parts.days * LocalDateTime.DAY;
    if (zone === null || IcsTime.isUtc(zone)) return later + parts.ms;
    return Zone.toWall(zone, Zone.toInstant(zone, later) + parts.ms);
  }

  /**
   * @param {number} start
   * @param {number} end Both wall times in the same zone
   * @param {string | null} zone
   * @returns {string | null} The duration between them as JSCalendar tells it: the whole days of the wall first (nominal), then what is left, exact: `P1D` is the same hour the next day
   *   even if it is 23 hours. Nothing if the end is before the start
   */
  static between(start, end, zone) {
    if (end < start) return null;
    const days = Math.floor((end - start) / LocalDateTime.DAY);
    const from = start + days * LocalDateTime.DAY;
    const real = zone !== null && !IcsTime.isUtc(zone);
    const ms = real ? Zone.toInstant(zone, end) - Zone.toInstant(zone, from) : end - from;
    return ms < 0 ? null : IcsTime.durationText({ days, ms });
  }

  /**
   * @param {number} start
   * @param {number} end Two dates, as wall times at midnight
   * @returns {string | null} `P3D`: the whole days from the first to the second
   */
  static days(start, end) {
    return end < start ? null : IcsTime.durationText({ days: Math.round((end - start) / LocalDateTime.DAY), ms: 0 });
  }
}
