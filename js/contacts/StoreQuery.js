// @ts-check

/** @import { Filter } from './Filter.js' */

/**
 * Lo que se pregunta casi siempre a un almacen (`ListStore` u otro adaptador), hecho con sus verbos: buscar y traer lo encontrado, que en JMAP son dos
 * llamadas (`query` da los ids y `get`, los objetos). No es parte del contrato: sirve con cualquier adaptador, porque solo usa `query` y `get`.
 *
 * @typedef {{get: (args?: any) => Promise<{list: any[]}>, query: (args?: any) => Promise<{ids: string[]}>}} StoreQuery.Store
 */
export class StoreQuery {
  /**
   * @param {StoreQuery.Store} store
   * @param {{filter?: Filter.Any | null, sort?: {property: string, isAscending?: boolean}[] | null, position?: number, limit?: number | null}} [query]
   * @param {string[] | null} [properties] Solo esos campos; sin decirlo, enteros
   * @returns {Promise<any[]>} Lo que cumple, en su orden
   */
  static async list(store, query = {}, properties = null) {
    const { ids } = await store.query(query);
    return ids.length ? (await store.get({ ids, properties })).list : [];
  }

  /**
   * @param {StoreQuery.Store} store
   * @returns {Promise<any[]>} Todo lo que hay, en su orden: para quien calcula sobre la lista entera (agrupar, indexar) y no puede preguntar por partes
   */
  static async all(store) {
    return (await store.get()).list;
  }

  /**
   * @param {StoreQuery.Store} store
   * @param {{filter?: Filter.Any | null}} [query]
   * @returns {Promise<Set<string>>} Los ids de lo que cumple, sin traer los objetos: para saber si algo esta
   */
  static async ids(store, query = {}) {
    return new Set((await store.query(query)).ids);
  }

  /**
   * @param {StoreQuery.Store} store
   * @param {string} id
   * @param {Filter.Any | null} [filter] Y que ademas cumpla esto (que sea de una clase)
   * @returns {Promise<any | undefined>} El que tiene ese id; nada si no esta o no cumple
   */
  static async one(store, id, filter = null) {
    if (!filter) return (await store.get({ ids: [id] })).list[0];
    return (await StoreQuery.list(store, { filter: { operator: 'AND', conditions: [{ uid: id }, filter] } }))[0];
  }
}
