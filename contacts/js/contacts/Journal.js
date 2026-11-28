// @ts-check

import { StoreError } from 'pimpinela-core/StoreError.js';

/**
 * What has happened in a list since it is watched, in order: which id was created, changed or removed. From there comes what `changes` answers (what has changed since
 * a state), as in JMAP (RFC 8620, 5.2). The state itself is not its own but that of what is stored (`Journal.fingerprint`): the same whoever reads it. The record
 * only notes, for each state it has seen, where its own stood (`observe`).
 *
 * It belongs to the list, not to whoever asks: several stores over the same list share theirs. With whoever notifies what changes in it, whoever writes it
 * (`ChangeFeed`), it finds out through it; without it, from what it is told (`record`).
 *
 * It lives in memory: of a state it has not seen it knows nothing (`cannotCalculateChanges`, e.g. that of another tab), and whoever asks reads everything again.
 */
export class Journal {
  /** @type {string} */
  #token;

  /** @type {{id: string, what: 'created' | 'updated' | 'destroyed'}[]} */
  #log = [];

  /** Where the record stood the first time each state was seen @type {Map<string, number>} */
  #marks = new Map();

  /** The last state seen, and where the record stood then
   * @type {string | null} */
  #current = null;

  /** @type {number} */
  #currentAt = 0;

  /** Whether it finds out by itself what changes: then whoever writes does not have to tell it */
  /** @type {boolean} */
  told;

  /**
   * @param {object} [options]
   * @param {{feed: EventTarget, collection: string}} [options.told] Whoever notifies what changes in the list, and what it is called there
   * @param {string} [options.token] What tells apart the intermediate states of a split `changes` (`@token:n`) from those of another time
   */
  constructor({ told, token = Math.random().toString(36).slice(2, 10) } = {}) {
    this.#token = token;
    this.told = Boolean(told);
    told?.feed.addEventListener('change', event => {
      const { collection, added, changed, removed } = /** @type {CustomEvent} */ (event).detail;
      if (collection !== told.collection) return;
      this.record(added, 'created');
      this.record(changed, 'updated');
      this.record(removed, 'destroyed');
    });
  }

  /**
   * @param {any} list The whole list, as it is stored
   * @returns {string} Its state: it comes from what is there, so two that read the same list give the same and any change changes it (53-bit hash of its JSON)
   */
  static fingerprint(list) {
    const text = JSON.stringify(list);
    let [h1, h2] = [0xdeadbeef, 0x41c6ce57];
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ code, 2654435761);
      h2 = Math.imul(h2 ^ code, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + text.length.toString(36);
  }

  /**
   * Notes a state that has been seen, with what the record held up to that moment; the first one seen, which is the lowest, rules: if it is seen again, it is not
   * moved, and `changes` from it gives more (never less).
   *
   * If the state is another one and nothing has been recorded between them, someone wrote without saying so (another tab, another store without notice): it is not known what changed,
   * and the changes of the states before cannot be counted (`cannotCalculateChanges`).
   *
   * @param {string} state
   */
  observe(state) {
    if (state === this.#current) return;
    if (this.#current !== null && this.#log.length === this.#currentAt) this.#marks.clear();
    if (!this.#marks.has(state)) this.#marks.set(state, this.#log.length);
    [this.#current, this.#currentAt] = [state, this.#log.length];
  }

  /** @param {string[]} ids @param {'created' | 'updated' | 'destroyed'} what */
  record(ids, what) {
    for (const id of ids) this.#log.push({ id, what });
  }

  /**
   * @param {string} sinceState A state that has been seen, or one of the intermediate ones this same store gives when split with `maxChanges`
   * @param {string} nowState El estado de ahora
   * @param {number | null} [maxChanges]
   * @returns {{oldState: string, newState: string, hasMoreChanges: boolean, created: string[], updated: string[], destroyed: string[]}} Each id once, as
   *   it was and as it is left: what was created and removed in between does not show up. With `maxChanges`, up to there: keep asking from `newState`
   * @throws {StoreError} `cannotCalculateChanges` if the state is not from this time
   */
  since(sinceState, nowState, maxChanges = null) {
    const inside = /^@(.+):(\d+)$/.exec(String(sinceState));
    const since = inside ? (inside[1] === this.#token ? Number(inside[2]) : -1) : (this.#marks.get(String(sinceState)) ?? -1);
    if (since < 0 || since > this.#log.length) throw new StoreError('cannotCalculateChanges');
    if (maxChanges !== null && (!Number.isInteger(maxChanges) || maxChanges <= 0)) throw new StoreError('invalidArguments', 'maxChanges');

    /** @type {Map<string, {first: string, last: string}>} */
    const seen = new Map();
    let upTo = since;
    for (; upTo < this.#log.length; upTo++) {
      const { id, what } = this.#log[upTo];
      if (!seen.has(id) && maxChanges !== null && seen.size >= maxChanges) break;
      seen.set(id, { first: seen.get(id)?.first ?? what, last: what });
    }

    /** @type {{created: string[], updated: string[], destroyed: string[]}} */
    const result = { created: [], updated: [], destroyed: [] };
    for (const [id, { first, last }] of seen) {
      const [was, is] = [first !== 'created', last !== 'destroyed'];
      if (was && is) result.updated.push(id);
      else if (is) result.created.push(id);
      else if (was) result.destroyed.push(id);
    }
    return { oldState: String(sinceState), newState: upTo < this.#log.length ? `@${this.#token}:${upTo}` : nowState, hasMoreChanges: upTo < this.#log.length, ...result };
  }
}
