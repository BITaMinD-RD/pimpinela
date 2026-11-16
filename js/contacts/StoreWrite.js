// @ts-check

import { StoreError } from './StoreError.js';

/**
 * Lo que se escribe en un almacen (`ListStore` u otro adaptador) con sus verbos, para quien trabaja con la lista entera y no con un campo: lee la lista, deja
 * que `change` la deje como la quiere y escribe la diferencia en un solo `set` (crear, cambiar campo a campo y quitar). No es parte del contrato: sirve con
 * cualquier adaptador, porque solo usa `get` y `set`.
 *
 * Solo dice lo que cambia, no el orden de la lista: un `set` no puede ponerla en otro orden, y lo creado va detras.
 */
export class StoreWrite {
  /** Las veces que se vuelve a leer y a escribir si otro cambia la lista entre medias (`stateMismatch`) */
  static TRIES = 5;

  /**
   * @param {any[]} before
   * @param {any[]} after
   * @returns {{create: Record<string, any>, update: Record<string, Record<string, any>>, destroy: string[]}} Lo que hay que hacer para pasar de una lista a
   *   otra, por id: lo nuevo, lo que cambia (campo de arriba a campo de arriba, `null` el que se quita) y lo que sobra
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
   * @returns {Record<string, any>} Los campos de arriba que cambian, con su valor nuevo, y `null` los que ya no estan (`Patch`)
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
   * Cambia la lista de un almacen: lee, deja que `change` la cambie y escribe la diferencia, solo si el almacen sigue como se leyo (`ifInState`); si no, vuelve
   * a leer y a empezar.
   *
   * @param {any} store
   * @param {(list: any[]) => any[] | void | Promise<any[] | void>} change La lista de ahora (se puede cambiar) y la que queda; sin devolver nada, no se escribe
   * @returns {Promise<void>}
   * @throws {Error} Si algun objeto no entra (`notCreated`, `notUpdated`, `notDestroyed`) o la lista no deja de cambiar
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
   * @param {{notCreated?: Record<string, StoreError.SetError>, notUpdated?: Record<string, StoreError.SetError>, notDestroyed?: Record<string, StoreError.SetError>}} result Lo que da `set`
   * @throws {Error} Si algun objeto no entro
   */
  static check(result) {
    const failed = [result.notCreated, result.notUpdated, result.notDestroyed].flatMap(part => Object.entries(part ?? {}));
    if (failed.length) throw new Error(`No se ha podido guardar: ${failed.map(([id, error]) => `${id} (${error.type}${error.description ? `: ${error.description}` : ''})`).join(', ')}`);
  }
}
