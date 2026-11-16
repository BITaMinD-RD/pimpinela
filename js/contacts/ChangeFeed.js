// @ts-check

/**
 * Lo que cambia en las entradas y las pertenencias, por id: quien las guarda dice como estaban y como quedan (`record`), y quien las enseña escucha
 * solo lo suyo (`change`), en vez de volver a leerlo y pintarlo todo. Lo mismo escriba quien escriba sobre los mismos datos (`of`).
 *
 *   feed.addEventListener('change', event => { const { collection, added, changed, removed } = event.detail; ... });
 */
export class ChangeFeed extends EventTarget {
  /** @type {WeakMap<object, ChangeFeed>} */
  static #feeds = new WeakMap();

  /**
   * @param {object} source Los datos de debajo: el mismo almacen, el mismo aviso
   * @returns {ChangeFeed}
   */
  static of(source) {
    if (!ChangeFeed.#feeds.has(source)) ChangeFeed.#feeds.set(source, new ChangeFeed());
    return /** @type {ChangeFeed} */ (ChangeFeed.#feeds.get(source));
  }

  /**
   * @param {{id: string}[] | null | undefined} before
   * @param {{id: string}[] | null | undefined} after
   * @returns {ChangeFeed.Change} Por id: lo que no estaba, lo que esta distinto y lo que ya no esta
   */
  static diff(before, after) {
    const old = new Map((before ?? []).map(item => [item.id, JSON.stringify(item)]));
    const now = new Map((after ?? []).map(item => [item.id, JSON.stringify(item)]));
    return {
      added: [...now.keys()].filter(id => !old.has(id)),
      changed: [...now.keys()].filter(id => old.has(id) && old.get(id) !== now.get(id)),
      removed: [...old.keys()].filter(id => !now.has(id))
    };
  }

  /**
   * Avisa de lo que ha cambiado de una coleccion, si algo ha cambiado.
   *
   * @param {string} collection `entries` o `memberships`
   * @param {{id: string}[] | null | undefined} before
   * @param {{id: string}[] | null | undefined} after
   * @returns {ChangeFeed.Change | null} Lo que se ha dicho; nada si estaba igual
   */
  record(collection, before, after) {
    const change = ChangeFeed.diff(before, after);
    if (!change.added.length && !change.changed.length && !change.removed.length) return null;
    this.dispatchEvent(new CustomEvent('change', { detail: { collection, ...change } }));
    return change;
  }
}

/**
 * @typedef {{added: string[], changed: string[], removed: string[]}} ChangeFeed.Change
 */
