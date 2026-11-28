// @ts-check

import { ListStore } from 'pimpinela-core/ListStore.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';
import { ENTRY_CONDITIONS, MEMBERSHIP_CONDITIONS, ENTRY_SORTS, MEMBERSHIP_SORTS } from './Conditions.js';
/** @import { Filter } from 'pimpinela-core/Filter.js' */
/** @import { Journal } from 'pimpinela-core/Journal.js' */

/** @typedef {ListStore} MasterStore.Store */

/**
 * The store of a master of a repository that reads and writes them whole (`getMaster`, `updateMaster`): what its `storeOf` gives to whoever has nothing
 * better. That way any repository of the editors, a test one too, meets the query contract (`ListStore`) with one line.
 */
export class MasterStore {
  /**
   * @param {string} kind
   * @returns {Filter.Conditions} What can be asked of that master: that of the entries (or of one of its kinds), that of the memberships or, of another, only by id
   */
  static conditionsOf(kind) {
    if (kind === 'memberships') return MEMBERSHIP_CONDITIONS;
    return kind === 'entries' || OrganizationsEntry.rolesOf(kind) ? ENTRY_CONDITIONS : { uid: (item, id) => item.id === id };
  }

  /**
   * @param {string} kind
   * @returns {readonly string[]} The fields that master can be sorted by: like `conditionsOf`, and of another, none
   */
  static sortsOf(kind) {
    if (kind === 'memberships') return MEMBERSHIP_SORTS;
    return kind === 'entries' || OrganizationsEntry.rolesOf(kind) ? ENTRY_SORTS : [];
  }

  /**
   * @param {{getMaster: (kind: string) => Promise<any[]>, updateMaster: (kind: string, change: (list: any[]) => any) => Promise<void>, masterStamp?: (kind: string) => string | Promise<string>}} repo
   *   `masterStamp`, if it has one: something cheap that changes when that master changes (`ListStore.List.stamp`), so as not to read it whole on every question
   * @param {string} kind
   * @param {{conditions?: Filter.Conditions, sorts?: readonly string[], journal?: Journal}} [options] `sorts`: the fields it is sorted by; `journal`: that of that master, if several stores have to see the same state
   * @returns {ListStore}
   */
  static of(repo, kind, { conditions = MasterStore.conditionsOf(kind), sorts = MasterStore.sortsOf(kind), journal } = {}) {
    return new ListStore({ list: { read: () => repo.getMaster(kind), update: change => repo.updateMaster(kind, change), ...(repo.masterStamp && { stamp: () => /** @type {any} */ (repo).masterStamp(kind) }) }, conditions, sorts, ...(journal && { journal }) });
  }
}
