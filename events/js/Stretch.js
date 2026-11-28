// @ts-check

import { StoreError } from 'pimpinela-core/StoreError.js';
import { LocalDateTime } from './LocalDateTime.js';
import { Duration } from './Duration.js';
import { Zone } from './Zone.js';
import { Times } from './Times.js';
import { Recurrence } from './Recurrence.js';
import { Occurrence } from './Occurrence.js';

/**
 * The conditions `after` and `before` of a query (`MODEL.md` 2.3, 3.2): "in the stretch `[after, before)`". They are one question and not two, because a recurring event that is not
 * expanded is in the stretch if **one of its times** is both after `after` and before `before`: so the two of a condition are joined into the single internal condition `@stretch`
 * before the filter is looked at, and that is what the table of conditions (`Conditions.js`) knows.
 *
 * A bound with no `Z` is a LocalDateTime and is read in the `timeZone` of the query; that is the only thing that zone is for. `after` and `before` of different conditions (an `AND` of two) are two stretches. Names that start with `@` are internal and never accepted from a client.
 *
 * @typedef {{after?: number, before?: number}} Stretch.Bounds Instants; one missing is open
 */
export class Stretch {
  /** The name of the internal condition */
  static CONDITION = '@stretch';

  /**
   * @param {unknown} value
   * @param {string} name
   * @param {string} zone The zone of the query, in which a bound with no `Z` is read
   * @returns {number | undefined}
   * @throws {StoreError} `invalidArguments` if it is neither a UTCDateTime nor a LocalDateTime
   */
  static #bound(value, name, zone) {
    if (value === undefined) return undefined;
    const instant = LocalDateTime.parseUtc(value);
    if (instant !== null) return instant;
    const wall = LocalDateTime.parse(value);
    if (wall === null) throw new StoreError('invalidArguments', `${name} must be a UTCDateTime (2026-12-30T08:00:00Z) or a LocalDateTime of the zone of the query (2026-12-30T09:00:00)`);
    return Zone.toInstant(zone, wall);
  }

  /**
   * @param {any} filter
   * @param {string} [zone] The `timeZone` of the query: where a bound with no `Z` is read (that is all it is for)
   * @returns {any} The same filter with each `after` and `before` of a condition turned into one `@stretch`
   * @throws {StoreError} `invalidArguments` for an `after` or `before` that is not a UTCDateTime; `unsupportedFilter` for an internal name
   */
  static rewrite(filter, zone = 'UTC') {
    if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return filter;
    if ('operator' in filter) return { ...filter, conditions: Array.isArray(filter.conditions) ? filter.conditions.map((/** @type {any} */ part) => Stretch.rewrite(part, zone)) : filter.conditions };
    const { after, before, ...rest } = filter;
    const internal = Object.keys(rest).find(name => name.startsWith('@'));
    if (internal !== undefined) throw new StoreError('unsupportedFilter', internal);
    if (after === undefined && before === undefined) return filter;
    return { ...rest, [Stretch.CONDITION]: { after: Stretch.#bound(after, 'after', zone), before: Stretch.#bound(before, 'before', zone) } };
  }

  /**
   * @param {any} filter
   * @param {string} [zone] The `timeZone` of the query
   * @returns {Stretch.Bounds} The `after` and `before` that every event of the answer has to respect: those of the condition itself or of the conditions it is an `AND` of, not those
   *   inside an `OR` or a `NOT` (which can only be looked at one event at a time)
   */
  static window(filter, zone = 'UTC') {
    if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return {};
    if ('operator' in filter) {
      if (filter.operator !== 'AND' || !Array.isArray(filter.conditions)) return {};
      const parts = filter.conditions.map((/** @type {any} */ part) => Stretch.window(part, zone));
      const [afters, befores] = [parts.map((/** @type {Stretch.Bounds} */ part) => part.after), parts.map((/** @type {Stretch.Bounds} */ part) => part.before)];
      const [after, before] = [afters.filter(Number.isFinite), befores.filter(Number.isFinite)];
      return { after: after.length ? Math.max(...after) : undefined, before: before.length ? Math.min(...before) : undefined };
    }
    const { after, before } = filter;
    return { after: Stretch.#bound(after, 'after', zone), before: Stretch.#bound(before, 'before', zone) };
  }

  /**
   * Which wall times in a zone an occurrence in the stretch can have: a day more at each side for the changes of offset, and the length of the event before `after`, because an
   * occurrence that began earlier is still in it.
   *
   * @param {any} event With a `start`
   * @param {string} zone The zone the event is read in
   * @param {Stretch.Bounds} bounds
   * @returns {{from: number, to: number}} Wall times, open (infinite) where the bound is
   */
  static wallWindow(event, zone, { after, before }) {
    const length = Duration.parse(event.duration);
    const slack = 2 * LocalDateTime.DAY;
    return {
      from: after === undefined || !Number.isFinite(after) ? -Infinity : Zone.toWall(zone, after) - (length ? length.days * LocalDateTime.DAY + length.ms : 0) - slack,
      to: before === undefined || !Number.isFinite(before) ? Infinity : Zone.toWall(zone, before) + slack
    };
  }

  /**
   * The test of `@stretch` over a row of a query (see `EventStore`): the row says its `@span` (an occurrence or an event that is not recurring), or is a recurring event that was not
   * expanded and has `@recurring`, which is in if any of its times is.
   *
   * @param {any} row
   * @param {Stretch.Bounds} bounds
   * @returns {boolean}
   */
  static matches(row, { after, before }) {
    if (!row['@recurring']) return Times.inStretch(row['@span'], after, before);
    // A rule that never ends has times as late as one wants: with nothing that closes the stretch, one of them is in it
    if (before === undefined && Recurrence.isUnbounded(row)) return true;
    const zone = typeof row.timeZone === 'string' ? row.timeZone : row['@zone'];
    return Recurrence.ids(row, Stretch.wallWindow(row, zone, { after, before }))
      .some(id => Times.inStretch(Times.span(Occurrence.make(row, id), row['@zone']), after, before));
  }
}
