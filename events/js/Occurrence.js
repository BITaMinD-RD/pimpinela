// @ts-check

import { Patch } from 'pimpinela-core/Patch.js';
import { LocalDateTime } from './LocalDateTime.js';
import { Recurrence } from './Recurrence.js';

/**
 * One time of a recurring event, addressed by an occurrence id: the id of the event, a `#`, and the recurrence id (`swim#2026-12-21T18:00:00`, `MODEL.md` 2.5). Occurrences are never
 * stored: they are made from the event when they are asked for, by `get` of their id or by `query` with `expandRecurrences`.
 */
export class Occurrence {
  /**
   * @param {string} eventId
   * @param {string} recurrenceId
   * @returns {string}
   */
  static idOf(eventId, recurrenceId) {
    return `${eventId}#${recurrenceId}`;
  }

  /**
   * @param {unknown} id
   * @returns {{eventId: string, recurrenceId: string} | null} The two parts of an occurrence id; nothing if it is not one (no `#`, or what follows is not a LocalDateTime)
   */
  static split(id) {
    if (typeof id !== 'string') return null;
    const at = id.lastIndexOf('#');
    if (at <= 0 || LocalDateTime.parse(id.slice(at + 1)) === null) return null;
    return { eventId: id.slice(0, at), recurrenceId: id.slice(at + 1) };
  }

  /**
   * The event as one of its times: the rules out, the overrides of that time in, the recurrence id and the id of the occurrence in.
   *
   * @param {any} event A stored event, with its `id`
   * @param {string} recurrenceId The time as the rules give it, before any override
   * @returns {any} The occurrence, whose `id` is the occurrence id and whose `uid` is the one of the event; its `start` is the recurrence id unless the override moves it
   * @throws {StoreError} `invalidPatch` if the override of that time is not a patch that can be applied
   */
  static make(event, recurrenceId) {
    const { recurrenceRules, excludedRecurrenceRules, recurrenceOverrides, ...rest } = event;
    const { excluded, ...patch } = recurrenceOverrides?.[recurrenceId] ?? {};
    const occurrence = Patch.apply({ ...rest, start: recurrenceId }, patch);
    return {
      ...occurrence,
      id: Occurrence.idOf(event.id, recurrenceId),
      uid: event.uid,
      baseEventId: event.id,
      recurrenceId,
      ...(typeof event.timeZone === 'string' && { recurrenceIdTimeZone: event.timeZone })
    };
  }

  /**
   * @param {any} event
   * @param {string} recurrenceId
   * @returns {any | null} The occurrence of that time; nothing if the event has no such time (the rules do not give it, or it is excluded)
   */
  static of(event, recurrenceId) {
    if (!event.start || !Recurrence.isRecurring(event)) return null;
    const wall = LocalDateTime.parse(recurrenceId);
    if (wall === null || !Recurrence.ids(event, { from: wall, to: wall }).includes(recurrenceId)) return null;
    return Occurrence.make(event, recurrenceId);
  }
}
