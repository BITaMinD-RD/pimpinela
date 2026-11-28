// @ts-check

/** @import { Filter } from 'pimpinela-core/Filter.js' */

/**
 * What is almost always asked of a store (`ListStore` or another adapter), made with its verbs: search and bring what was found, which in JMAP are two
 * calls (`query` gives the ids and `get`, the objects). It is not part of the contract: it works with any adapter, because it only uses `query` and `get`.
 *
 * @typedef {{get: (args?: any) => Promise<{list: any[]}>, query: (args?: any) => Promise<{ids: string[]}>}} StoreQuery.Store
 */
export class StoreQuery {
  /**
   * @param {StoreQuery.Store} store
   * @param {{filter?: Filter.Any | null, sort?: {property: string, isAscending?: boolean}[] | null, position?: number, limit?: number | null}} [query]
   * @param {string[] | null} [properties] Only those fields; without it, whole
   * @returns {Promise<any[]>} What matches, in its order
   */
  static async list(store, query = {}, properties = null) {
    const { ids } = await store.query(query);
    return ids.length ? (await store.get({ ids, properties })).list : [];
  }

  /**
   * @param {StoreQuery.Store} store
   * @returns {Promise<any[]>} Everything there is, in its order: for whoever computes over the whole list (grouping, indexing) and cannot ask in parts
   */
  static async all(store) {
    return (await store.get()).list;
  }

  /**
   * @param {StoreQuery.Store} store
   * @param {{filter?: Filter.Any | null}} [query]
   * @returns {Promise<Set<string>>} The ids of what matches, without bringing the objects: to know whether something is there
   */
  static async ids(store, query = {}) {
    return new Set((await store.query(query)).ids);
  }

  /**
   * @param {StoreQuery.Store} store
   * @param {string} id
   * @param {Filter.Any | null} [filter] And that it also meets this (that it is of a kind)
   * @returns {Promise<any | undefined>} The one with that id; nothing if it is not there or does not match
   */
  static async one(store, id, filter = null) {
    if (!filter) return (await store.get({ ids: [id] })).list[0];
    return (await StoreQuery.list(store, { filter: { operator: 'AND', conditions: [{ uid: id }, filter] } }))[0];
  }
}
