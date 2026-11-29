// @ts-check

import { LocalDateTime } from './LocalDateTime.js';
import { Duration } from './Duration.js';
import { Zone } from './Zone.js';

/**
 * Where an event is in time (`MODEL.md` 2.3), worked out from what it says: `start`, `duration`, `events.end` and `timeZone`. Everything is an instant, in milliseconds.
 *
 * @typedef {{start: number, end: number}} Times.Span The first and the last instant; the same when the event has no length
 */
export class Times {
  /**
   * @param {any} event JSCalendar's `Event` with what Pimpinela adds
   * @param {string | null} [fallbackZone] The zone an event with no `timeZone` (zoneless, or all day) is read in: that of the query, or of its calendar, or `UTC` (the default); `null` is the clock of
   *   the device (`Zone.wallOf`), what a person means by a floating time, and `Zone.device()` is its name
   * @returns {Times.Span | null} Nothing for a floating event (a duration alone), and for one whose times cannot be read. With a start and a duration, from the start to the end;
   *   with a start alone, or an end alone, both are that instant. With an end and a duration, the start is worked out backwards
   */
  static span(event, fallbackZone = 'UTC') {
    const zone = typeof event.timeZone === 'string' ? event.timeZone : fallbackZone;
    const length = event.duration === undefined ? null : Duration.parse(event.duration);
    if (event.duration !== undefined && !length) return null;
    const [start, end] = [event.start, event['events.end']].map(text => (text === undefined ? undefined : LocalDateTime.parse(text)));
    if (start === null || end === null) return null;

    if (start !== undefined) {
      const first = Zone.instantOf(start, zone);
      // Days are nominal (the same wall time that many days later), the rest is exact
      return { start: first, end: length ? Zone.instantOf(start + length.days * LocalDateTime.DAY, zone) + length.ms : first };
    }
    if (end !== undefined) {
      const last = Zone.instantOf(end, zone);
      if (!length) return { start: last, end: last };
      return { start: Zone.instantOf(Zone.wallOf(last - length.ms, zone) - length.days * LocalDateTime.DAY, zone), end: last };
    }
    return null;
  }

  /**
   * The stretch rule, half open `[after, before)`: an event with a length is in it if it starts before its end and ends after its start; one with no length (or `PT0S`), if its instant is
   * in it. A floating event has no span and is in no stretch.
   *
   * @param {Times.Span | null} span
   * @param {number} [after]
   * @param {number} [before]
   * @returns {boolean}
   */
  static inStretch(span, after = -Infinity, before = Infinity) {
    if (!span) return false;
    if (span.start === span.end) return after <= span.start && span.start < before;
    return span.start < before && span.end > after;
  }
}
