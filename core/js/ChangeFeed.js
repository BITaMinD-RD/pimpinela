// @ts-check

/**
 * What changes in the collections of a store (the entries and the memberships, the events and the calendars...), by id: whoever stores them says how they were and how they are left (`record`), and whoever shows them listens
 * only to its own (`change`), instead of reading and painting everything again. The same whoever writes over the same data (`of`).
 *
 *   feed.addEventListener('change', event => { const { collection, added, changed, removed } = event.detail; ... });
 */
export class ChangeFeed extends EventTarget {
  /** @type {WeakMap<object, ChangeFeed>} */
  static #feeds = new WeakMap();

  /**
   * @param {object} source The data underneath: the same store, the same notice
   * @returns {ChangeFeed}
   */
  static of(source) {
    if (!ChangeFeed.#feeds.has(source)) ChangeFeed.#feeds.set(source, new ChangeFeed());
    return /** @type {ChangeFeed} */ (ChangeFeed.#feeds.get(source));
  }

  /**
   * @param {{id: string}[] | null | undefined} before
   * @param {{id: string}[] | null | undefined} after
   * @returns {ChangeFeed.Change} By id: what was not there, what is different and what is no longer there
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
   * Notifies what has changed in a collection, if anything has changed.
   *
   * @param {string} collection The name of the collection (`entries`, `memberships`, `events`...)
   * @param {{id: string}[] | null | undefined} before
   * @param {{id: string}[] | null | undefined} after
   * @returns {ChangeFeed.Change | null} What was said; nothing if it was the same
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
