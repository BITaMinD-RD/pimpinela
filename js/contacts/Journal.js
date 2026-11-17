// @ts-check

import { StoreError } from './StoreError.js';

/**
 * Lo que ha pasado en una lista desde que se mira, en orden: que id se creo, se cambio o se quito. De ahi sale lo que contesta `changes` (que ha cambiado desde
 * un estado), como en JMAP (RFC 8620, 5.2). El estado en si no es suyo sino de lo guardado (`Journal.fingerprint`): lo mismo lo lea quien lo lea. El registro
 * solo apunta, de cada estado que ha visto, por donde iba el suyo (`observe`).
 *
 * Es de la lista, no de quien pregunta: varios almacenes sobre la misma lista comparten el suyo. Con quien avise de lo que cambia en ella lo escriba quien lo
 * escriba (`ChangeFeed`), se entera por el; sin el, de lo que le digan (`record`).
 *
 * Vive en memoria: de un estado que no ha visto no sabe nada (`cannotCalculateChanges`, p. ej. el de otra pestana), y quien pregunta lo lee todo de nuevo.
 */
export class Journal {
  /** @type {string} */
  #token;

  /** @type {{id: string, what: 'created' | 'updated' | 'destroyed'}[]} */
  #log = [];

  /** Por donde iba el registro la primera vez que se vio cada estado @type {Map<string, number>} */
  #marks = new Map();

  /** El ultimo estado visto, y por donde iba el registro entonces
   * @type {string | null} */
  #current = null;

  /** @type {number} */
  #currentAt = 0;

  /** Si se entera el solo de lo que cambia: entonces quien escribe no tiene que decirselo */
  /** @type {boolean} */
  told;

  /**
   * @param {object} [options]
   * @param {{feed: EventTarget, collection: string}} [options.told] Quien avisa de lo que cambia en la lista, y como se llama alli
   * @param {string} [options.token] Lo que distingue los estados de en medio de `changes` partido (`@token:n`) de los de otra vez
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
   * @param {any} list La lista entera, como esta guardada
   * @returns {string} Su estado: sale de lo que hay, asi que dos que lean la misma lista dan el mismo y cualquier cambio lo cambia (hash de 53 bits de su JSON)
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
   * Apunta un estado que se ha visto, con lo que llevaba registrado hasta ese momento; el primero que se ve, que es el mas bajo, manda: si se vuelve a ver, no se
   * mueve, y `changes` desde el da de mas (nunca de menos).
   *
   * Si el estado es otro y entre uno y otro no se ha registrado nada, alguien escribio sin decirlo (otra pestana, otro almacen sin aviso): no se sabe que cambio,
   * y de los estados de antes no se puede contar los cambios (`cannotCalculateChanges`).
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
   * @param {string} sinceState Un estado que se ha visto, o uno de los de en medio que da este mismo cuando se parte con `maxChanges`
   * @param {string} nowState El estado de ahora
   * @param {number | null} [maxChanges]
   * @returns {{oldState: string, newState: string, hasMoreChanges: boolean, created: string[], updated: string[], destroyed: string[]}} Cada id una vez, por
   *   como estaba y como queda: lo creado y quitado entre medias no sale. Con `maxChanges`, hasta ahi: se sigue preguntando desde `newState`
   * @throws {StoreError} `cannotCalculateChanges` si el estado no es de esta vez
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
