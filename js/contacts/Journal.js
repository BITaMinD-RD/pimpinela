// @ts-check

import { StoreError } from './StoreError.js';

/**
 * Lo que ha pasado en una lista desde que se mira, en orden: que id se creo, se cambio o se quito. De ahi salen el estado de un almacen (`state`: por donde
 * va) y lo que contesta a `changes` (que ha cambiado desde un estado), como en JMAP (RFC 8620, 5.2).
 *
 * Es de la lista, no de quien pregunta: varios almacenes sobre la misma lista comparten el suyo y ven el mismo estado. Con quien avise de lo que cambia en ella
 * lo escriba quien lo escriba (`ChangeFeed`), se entera por el; sin el, de lo que le digan (`record`).
 *
 * Vive en memoria: de un estado de otra vez no sabe nada (`cannotCalculateChanges`), y quien pregunta lo lee todo de nuevo.
 */
export class Journal {
  /** @type {string} */
  #token;

  /** @type {{id: string, what: 'created' | 'updated' | 'destroyed'}[]} */
  #log = [];

  /** Si se entera el solo de lo que cambia: entonces quien escribe no tiene que decirselo */
  /** @type {boolean} */
  told;

  /**
   * @param {object} [options]
   * @param {{feed: EventTarget, collection: string}} [options.told] Quien avisa de lo que cambia en la lista, y como se llama alli
   * @param {string} [options.token] Lo que distingue sus estados de los de otra vez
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

  /** @returns {string} Por donde va: cambia con cada cosa que se crea, se cambia o se quita */
  get state() {
    return `${this.#token}:${this.#log.length}`;
  }

  /** @param {string[]} ids @param {'created' | 'updated' | 'destroyed'} what */
  record(ids, what) {
    for (const id of ids) this.#log.push({ id, what });
  }

  /**
   * @param {string} sinceState
   * @param {number | null} [maxChanges]
   * @returns {{oldState: string, newState: string, hasMoreChanges: boolean, created: string[], updated: string[], destroyed: string[]}} Cada id una vez, por
   *   como estaba y como queda: lo creado y quitado entre medias no sale. Con `maxChanges`, hasta ahi: se sigue preguntando desde `newState`
   * @throws {StoreError} `cannotCalculateChanges` si el estado no es de esta vez
   */
  since(sinceState, maxChanges = null) {
    const [token, count] = String(sinceState).split(':');
    const since = Number(count);
    if (token !== this.#token || !Number.isInteger(since) || since < 0 || since > this.#log.length) throw new StoreError('cannotCalculateChanges');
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
    return { oldState: String(sinceState), newState: `${this.#token}:${upTo}`, hasMoreChanges: upTo < this.#log.length, ...result };
  }
}
