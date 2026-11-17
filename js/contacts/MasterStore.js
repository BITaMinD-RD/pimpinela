// @ts-check

import { ListStore } from './ListStore.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';
import { ENTRY_CONDITIONS, MEMBERSHIP_CONDITIONS, ENTRY_SORTS, MEMBERSHIP_SORTS } from './Conditions.js';
/** @import { Filter } from './Filter.js' */
/** @import { Journal } from './Journal.js' */

/** @typedef {ListStore} MasterStore.Store */

/**
 * El almacen de un maestro de un repositorio que los lee y los escribe enteros (`getMaster`, `updateMaster`): lo que da su `storeOf` quien no tiene nada
 * mejor. Asi cualquier repositorio de los editores, tambien uno de pruebas, cumple el contrato de preguntar (`ListStore`) con una linea.
 */
export class MasterStore {
  /**
   * @param {string} kind
   * @returns {Filter.Conditions} Lo que se puede preguntar de ese maestro: lo de las entradas (o de una clase suya), lo de las pertenencias o, de otro, solo por id
   */
  static conditionsOf(kind) {
    if (kind === 'memberships') return MEMBERSHIP_CONDITIONS;
    return kind === 'entries' || OrganizationsEntry.rolesOf(kind) ? ENTRY_CONDITIONS : { uid: (item, id) => item.id === id };
  }

  /**
   * @param {string} kind
   * @returns {readonly string[]} Por que campos se puede ordenar ese maestro: como `conditionsOf`, y de otro, por ninguno
   */
  static sortsOf(kind) {
    if (kind === 'memberships') return MEMBERSHIP_SORTS;
    return kind === 'entries' || OrganizationsEntry.rolesOf(kind) ? ENTRY_SORTS : [];
  }

  /**
   * @param {{getMaster: (kind: string) => Promise<any[]>, updateMaster: (kind: string, change: (list: any[]) => any) => Promise<void>, masterStamp?: (kind: string) => string | Promise<string>}} repo
   *   `masterStamp`, si lo tiene: algo barato que cambia cuando cambia ese maestro (`ListStore.List.stamp`), para no leerlo entero a cada pregunta
   * @param {string} kind
   * @param {{conditions?: Filter.Conditions, sorts?: readonly string[], journal?: Journal}} [options] `sorts`: por que campos se ordena; `journal`: el de ese maestro, si varios almacenes tienen que ver el mismo estado
   * @returns {ListStore}
   */
  static of(repo, kind, { conditions = MasterStore.conditionsOf(kind), sorts = MasterStore.sortsOf(kind), journal } = {}) {
    return new ListStore({ list: { read: () => repo.getMaster(kind), update: change => repo.updateMaster(kind, change), ...(repo.masterStamp && { stamp: () => /** @type {any} */ (repo).masterStamp(kind) }) }, conditions, sorts, ...(journal && { journal }) });
  }
}
