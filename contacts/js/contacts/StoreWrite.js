// @ts-check

import { StoreError } from 'pimpinela-core/StoreError.js';

/**
 * What is written to a store (`ListStore` or another adapter) with its verbs, for whoever works with the whole list and not with a field: it reads the list, lets
 * `change` leave it as it wants and writes the difference in a single `set` (create, change field by field and remove). It is not part of the contract: it works with
 * any adapter, because it only uses `get` and `set`.
 *
 * It only says what changes, not the order of the list: a `set` cannot put it in another order, and what is created goes last.
 */
export class StoreWrite {
  /** The number of times it is read and written again if someone else changes the list in between (`stateMismatch`) */
  static TRIES = 5;

  /**
   * @param {any[]} before
   * @param {any[]} after
   * @returns {{create: Record<string, any>, update: Record<string, Record<string, any>>, destroy: string[]}} What has to be done to go from one list to
   *   the other, by id: what is new, what changes (top-level field to top-level field, `null` the one that is removed) and what is left over
   */
  static diff(before, after) {
    const old = new Map(before.map(item => [item.id, item]));
    const kept = new Set(after.map(item => item.id));
    /** @type {Record<string, any>} */
    const create = {};
    /** @type {Record<string, Record<string, any>>} */
    const update = {};
    for (const item of after) {
      const was = old.get(item.id);
      if (!was) { create[item.id] = item; continue; }
      const patch = StoreWrite.patchOf(was, item);
      if (Object.keys(patch).length) update[item.id] = patch;
    }
    return { create, update, destroy: before.filter(item => !kept.has(item.id)).map(item => item.id) };
  }

  /**
   * @param {Record<string, any>} before
   * @param {Record<string, any>} after
   * @returns {Record<string, any>} The top-level fields that change, with their new value, and `null` those that are no longer there (`Patch`)
   */
  static patchOf(before, after) {
    /** @type {Record<string, any>} */
    const patch = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
      patch[key] = after[key] === undefined ? null : after[key];
    }
    return patch;
  }

  /**
   * Changes the list of a store: reads, lets `change` change it and writes the difference, only if the store is still as it was read (`ifInState`); if not, it goes back
   * to read and start again.
   *
   * @param {any} store
   * @param {(list: any[]) => any[] | void | Promise<any[] | void>} change The current list (can be changed) and the one that remains; returning nothing, nothing is written
   * @returns {Promise<void>}
   * @throws {Error} If some object does not go in (`notCreated`, `notUpdated`, `notDestroyed`) or the list does not stop changing
   */
  static async change(store, change) {
    for (let attempt = 0; attempt < StoreWrite.TRIES; attempt++) {
      const { state, list } = await store.get();
      const before = structuredClone(list);
      const after = (await change(list)) ?? before;
      const { create, update, destroy } = StoreWrite.diff(before, after);
      if (![create, update].some(part => Object.keys(part).length) && !destroy.length) return;
      try {
        StoreWrite.check(await store.set({ ifInState: state, create, update, destroy }));
        return;
      } catch (error) {
        if (!(error instanceof StoreError && error.type === 'stateMismatch')) throw error;
      }
    }
    throw new Error('La lista no deja de cambiar');
  }

  /**
   * @param {{notCreated?: Record<string, StoreError.SetError>, notUpdated?: Record<string, StoreError.SetError>, notDestroyed?: Record<string, StoreError.SetError>}} result What `set` gives
   * @throws {Error} Si algun objeto no entro
   */
  static check(result) {
    const failed = [result.notCreated, result.notUpdated, result.notDestroyed].flatMap(part => Object.entries(part ?? {}));
    if (failed.length) throw new Error(`No se ha podido guardar: ${failed.map(([id, error]) => `${id} (${error.type}${error.description ? `: ${error.description}` : ''})`).join(', ')}`);
  }
}
