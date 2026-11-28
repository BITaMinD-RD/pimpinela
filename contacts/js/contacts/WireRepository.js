// @ts-check

import { ENTRY_CONDITIONS } from './Conditions.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';
import { ViewStore } from 'pimpinela-core/ViewStore.js';
import { WireStore } from 'pimpinela-core/WireStore.js';

/**
 * What the editors (`MasterEditor.Stores`) need over stores that are on the other side of the network: entries and memberships come over Rosetta's
 * wire (`WireStore`), and each kind (`users`, `persons`, `teams`...) is a part of the entries (`ViewStore`), as in `ContactsRepository` it is a part of the
 * master. Nothing is read or written whole: the editors ask and write through the store's verbs, and a `stateMismatch` is retried by them (`StoreWrite`).
 */
export class WireRepository {
  /** The wire types */
  static KINDS = { entries: 'entries', memberships: 'memberships' };

  /**
   * @param {string} url Where the server answers (`POST`)
   * @param {{capability: string, fetch?: typeof fetch, headers?: Record<string, string>}} options `capability`: the one the server accepts in `using`
   * @returns {WireRepository}
   */
  static http(url, { capability, ...options }) {
    const send = WireStore.http(url, options);
    return new WireRepository(Object.fromEntries(Object.values(WireRepository.KINDS).map(kind => [kind, new WireStore({ send, kind, capability })])));
  }

  /** @type {Record<string, any>} */
  #stores;

  /** @type {Map<string, ViewStore>} */
  #views = new Map();

  /** @param {Record<string, any>} stores The stores of `entries` and `memberships`, or whichever there are, by type */
  constructor(stores) {
    this.#stores = stores;
  }

  /**
   * @param {string} kind A wire type, or a kind of entries
   * @returns {any} That store; a kind, the part of the entries that has its roles
   * @throws {Error} If it is neither of the two
   */
  storeOf(kind) {
    if (Object.hasOwn(this.#stores, kind)) return this.#stores[kind];
    const roles = OrganizationsEntry.rolesOf(kind);
    if (!roles) throw new Error(`No hay ningún almacén ${kind}`);
    if (!this.#views.has(kind)) this.#views.set(kind, new ViewStore({ store: this.#stores.entries, filter: OrganizationsEntry.filterOf(kind), conditions: ENTRY_CONDITIONS }));
    return this.#views.get(kind);
  }
}
