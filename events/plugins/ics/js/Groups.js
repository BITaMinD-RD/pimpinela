// @ts-check

import { LocalDateTime } from 'pimpinela-events/LocalDateTime.js';
import { Duration } from 'pimpinela-events/Duration.js';
import { Times } from 'pimpinela-events/Times.js';
import { Zone } from 'pimpinela-events/Zone.js';
import { IcsTime } from './IcsTime.js';

/**
 * A group of events (`MODEL.md` 2.6: the events that are `relatedTo` the uid of a group with `parent`) written as **one** event, as ROSETTA 5 allows: from the earliest start to the latest end of
 * its members, once they all have a start (the day of a match from the gathering to the shower, a trip from leaving home to coming back). The members are not written then.
 *
 * - The group event itself, if it is in the list, gives the rest of what the one event says (title, description, status, relations); its own time is not used, because the store does not keep it
 *   as the envelope of its members (MODEL 2.6). If it is not in the list the event has the uid of the group and the title of the member with the role `core` (else the first in time), and **no role**: a header made up here is not a stored event, and `X-PIM-ROLE:group` on it would be noise for a calendar that does not know Pimpinela (a header that is in the list keeps the role it has).
 * - A group with a member that has no start is **not** written as one: nobody can say where it ends. Its members that do have a start go as events of their own and the one that has none is left
 *   out by the writer as any other. ROSETTA 5 says "a group with a member nobody placed lists that member as left out", and that is what happens.
 * - One level: a group with a member that is itself the parent of another group is not collapsed.
 * - The envelope is in the zone of the member that starts first (a floating member is read as UTC to compare), all day if all its members are; its length is exact, in hours and minutes.
 */
export class Groups {
  /** What of the group event is its time, which is never the envelope's */
  static TIME = ['start', 'duration', 'timeZone', 'showWithoutTime', 'events.end', 'recurrenceRules', 'excludedRecurrenceRules', 'recurrenceOverrides', 'utcStart', 'utcEnd'];

  /** @param {Record<string, any>} event @returns {string} */
  static #uid = event => String(event.uid ?? event.id);

  /**
   * @param {Record<string, any>[]} events
   * @param {(uid: string, members: Record<string, any>[]) => boolean} [only] Which groups are written as one; without it, all that can be. A group it says no to goes as its members and its event, one by one
   * @returns {{events: Record<string, any>[], collapsed: string[]}} The list with each group that can be written as one replaced by that one event, where its first event was, and the uids of those groups
   */
  static collapse(events, only) {
    /** @type {Map<string, Record<string, any>[]>} */
    const members = new Map();
    for (const event of events) {
      for (const [uid, relation] of Object.entries(event.relatedTo ?? {})) {
        if (relation?.relation?.parent === true && uid !== Groups.#uid(event)) members.set(uid, [...(members.get(uid) ?? []), event]);
      }
    }
    /** @type {Map<Record<string, any>, string>} The group each event that is replaced belongs to */
    const replaced = new Map();
    /** @type {Map<string, Record<string, any>>} */
    const envelopes = new Map();
    for (const [uid, list] of members) {
      if (list.some(member => members.has(Groups.#uid(member)))) continue;
      if (only && !only(uid, list)) continue;
      const head = events.find(event => Groups.#uid(event) === uid);
      const envelope = Groups.#envelope(uid, list, head);
      if (!envelope) continue;
      envelopes.set(uid, envelope);
      for (const event of [...list, ...(head ? [head] : [])]) replaced.set(event, uid);
    }
    /** @type {Record<string, any>[]} */
    const result = [];
    for (const event of events) {
      const group = replaced.get(event);
      if (group === undefined) result.push(event);
      else if (envelopes.has(group)) {
        result.push(/** @type {Record<string, any>} */ (envelopes.get(group)));
        envelopes.delete(group);
      }
    }
    return { events: result, collapsed: [...members.keys()].filter(uid => [...replaced.values()].includes(uid)) };
  }

  /**
   * @param {string} uid
   * @param {Record<string, any>[]} members
   * @param {Record<string, any> | undefined} head
   * @returns {Record<string, any> | null} The one event; nothing if a member has no start or has times that cannot be read
   */
  static #envelope(uid, members, head) {
    if (members.some(member => member.start === undefined)) return null;
    try {
      const spans = members.map(member => /** @type {Times.Span} */ (Times.span(member)));
      if (spans.some(span => !span)) return null;
      const first = members[spans.findIndex(span => span.start === Math.min(...spans.map(other => other.start)))];
      const [from, to] = [Math.min(...spans.map(span => span.start)), Math.max(...spans.map(span => span.end))];
      const allDay = members.every(member => member.showWithoutTime === true);
      const zone = allDay || typeof first.timeZone !== 'string' ? null : first.timeZone;
      /** @type {Record<string, any>} */
      let time;
      if (allDay) {
        const days = Math.ceil((to - from) / LocalDateTime.DAY) || 1;
        time = { start: LocalDateTime.format(Math.floor(from / LocalDateTime.DAY) * LocalDateTime.DAY), timeZone: null, showWithoutTime: true, duration: IcsTime.durationText({ days, ms: 0 }) };
      } else {
        const wall = zone === null || IcsTime.isUtc(zone) ? from : Zone.toWall(zone, from);
        time = { start: LocalDateTime.format(wall), timeZone: zone, duration: IcsTime.durationText({ days: 0, ms: to - from }) };
      }
      if (!Duration.parse(time.duration)) return null;
      const lead = members.find(member => member['events.role'] === 'core') ?? first;
      const base = Object.fromEntries(Object.entries(head ?? {}).filter(([name]) => !Groups.TIME.includes(name)));
      return { '@type': 'Event', ...base, uid, ...(base.title === undefined && lead.title !== undefined && { title: lead.title }), ...time };
    } catch {
      return null;
    }
  }
}
