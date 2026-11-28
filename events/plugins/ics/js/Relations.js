// @ts-check

import { Duration } from 'pimpinela-events/Duration.js';
import { Ics } from './Ics.js';

/**
 * The `relatedTo` of an event (`MODEL.md` 2.6) against `RELATED-TO` (RFC 5545, 3.8.4.5, and RFC 9253): the parents and the children go as `RELTYPE=PARENT` and `CHILD`, any other key of
 * `relation` as the same name in capitals, and the four temporal relations of RFC 9253 as `TEMPORAL` says.
 *
 * Each key of a Pimpinela relation reads from the event that carries it to the one it points to. RFC 9253 puts the relation on the event that goes **before** and points it to the one that
 * goes after, with a `GAP` that is measured from the first to the second (`events.gap`, left out when it is `PT0S`). So a relation on an event that goes before is written on it as it is
 * (`finishtostart`: the gathering, the trip out), and one on an event that goes after (`starttofinish`: the shower, the trip back) is written on **the event it points to**, as the relation
 * of the one before, pointing back to the placed event, and marked with the key it had (`X-PIM-KEY`) so that reading it puts it on the placed event again. That needs the other event to be in
 * the file: a relation that has to be written on it and cannot is not written.
 */
export class Relations {
  /**
   * The temporal relations, as data. `type` is the `RELTYPE` of RFC 9253 that the relation is written with. `onTarget`: the event that carries the key goes after the one it points to, so
   * the line is written on the one it points to. The other two (`starttostart`, `finishtofinish`) are their own mirror: the line stays where the key is.
   */
  static TEMPORAL = /** @type {Record<string, {type: string, onTarget: boolean}>} */ ({
    finishtostart: { type: 'FINISHTOSTART', onTarget: false },
    starttofinish: { type: 'FINISHTOSTART', onTarget: true },
    starttostart: { type: 'STARTTOSTART', onTarget: false },
    finishtofinish: { type: 'FINISHTOFINISH', onTarget: false }
  });

  /** The parameter that says which key the line was written from, when the line is on the other event */
  static KEY_PARAM = 'X-PIM-KEY';

  /**
   * @param {{uid: string, relatedTo?: Record<string, any>}[]} events The events of the file
   * @returns {Map<string, Ics.Property[]>} The `RELATED-TO` lines of each event, by its uid, in the order of the events and their relations
   */
  static write(events) {
    const uids = new Set(events.map(event => event.uid));
    /** @type {Map<string, Ics.Property[]>} */
    const lines = new Map(events.map(event => [event.uid, []]));
    /** @type {Set<string>} */
    const seen = new Set();
    /** @param {string} uid @param {Ics.Property} property */
    const add = (uid, property) => {
      const id = JSON.stringify([uid, property]);
      if (seen.has(id)) return;
      seen.add(id);
      /** @type {Ics.Property[]} */ (lines.get(uid)).push(property);
    };
    for (const event of events) {
      for (const [target, relation] of Object.entries(event.relatedTo ?? {})) {
        const gap = relation?.['events.gap'];
        const withGap = typeof gap === 'string' && Duration.parse(gap, { signed: true }) && gap !== 'PT0S' ? { GAP: gap } : {};
        for (const key of Object.keys(relation?.relation ?? {}).filter(name => relation.relation[name] === true)) {
          const temporal = Relations.TEMPORAL[key];
          if (!temporal && !/^[a-z][a-z0-9-]*$/.test(key)) continue;
          if (temporal?.onTarget) {
            if (uids.has(target)) add(target, Ics.property('RELATED-TO', Ics.escape(event.uid), { RELTYPE: temporal.type, ...withGap, [Relations.KEY_PARAM]: key }));
          } else add(event.uid, Ics.property('RELATED-TO', Ics.escape(target), { RELTYPE: temporal?.type ?? key.toUpperCase(), ...withGap }));
        }
      }
    }
    return lines;
  }

  /**
   * @param {{uid: string, properties: Ics.Property[]}[]} entries The `RELATED-TO` lines of each event of the file, by uid
   * @returns {Map<string, Record<string, any>>} The `relatedTo` of each event that has one: a line marked with the key it came from is put on the event it points to, if that one is in the
   *   file, and on the one that carries it otherwise; any other line, as `PARENT` if it has no `RELTYPE`, on the one that carries it
   */
  static read(entries) {
    const uids = new Set(entries.map(entry => entry.uid));
    /** @type {Map<string, Record<string, any>>} */
    const related = new Map();
    for (const { uid, properties } of entries) {
      for (const { params, value } of properties) {
        const type = (params.RELTYPE ?? 'PARENT').toUpperCase();
        const other = Ics.unescape(value);
        const marked = (params[Relations.KEY_PARAM] ?? '').toLowerCase();
        const mirrored = Relations.TEMPORAL[marked]?.onTarget && Relations.TEMPORAL[marked].type === type && uids.has(other);
        const [holder, pointed, key] = mirrored ? [other, uid, marked] : [uid, other, type.toLowerCase()];
        const gap = params.GAP && Duration.parse(params.GAP, { signed: true }) && params.GAP !== 'PT0S' ? params.GAP : undefined;
        const map = related.get(holder) ?? {};
        related.set(holder, map);
        map[pointed] = { '@type': 'Relation', ...map[pointed], relation: { ...map[pointed]?.relation, [key]: true }, ...(gap && { 'events.gap': gap }) };
      }
    }
    return related;
  }
}
