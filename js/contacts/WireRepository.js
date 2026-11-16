// @ts-check

import { ENTRY_CONDITIONS } from './Conditions.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';
import { ViewStore } from './ViewStore.js';
import { WireStore } from './WireStore.js';

/**
 * Lo que necesitan los editores (`MasterEditor.Stores`) sobre almacenes que estan al otro lado de la red: las entradas y las pertenencias vienen por el cable de
 * Rosetta (`WireStore`), y cada clase (`users`, `persons`, `teams`...) es una parte de las entradas (`ViewStore`), como en `ContactsRepository` es una parte del
 * maestro. Nada se lee ni se escribe entero: los editores preguntan y escriben por los verbos del almacen, y un `stateMismatch` lo reintentan ellos (`StoreWrite`).
 */
export class WireRepository {
  /** Los tipos del cable */
  static KINDS = { entries: 'entries', memberships: 'memberships' };

  /**
   * @param {string} url Donde contesta el servidor (`POST`)
   * @param {{capability: string, fetch?: typeof fetch, headers?: Record<string, string>}} options `capability`: la que el servidor acepta en `using`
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

  /** @param {Record<string, any>} stores Los almacenes de `entries` y `memberships`, o los que haya, por tipo */
  constructor(stores) {
    this.#stores = stores;
  }

  /**
   * @param {string} kind Un tipo del cable, o una clase de entradas
   * @returns {any} Ese almacen; una clase, la parte de las entradas que tiene sus roles
   * @throws {Error} Si no es ninguno de los dos
   */
  storeOf(kind) {
    if (Object.hasOwn(this.#stores, kind)) return this.#stores[kind];
    const roles = OrganizationsEntry.rolesOf(kind);
    if (!roles) throw new Error(`No hay ningún almacén ${kind}`);
    if (!this.#views.has(kind)) this.#views.set(kind, new ViewStore({ store: this.#stores.entries, filter: OrganizationsEntry.filterOf(kind), conditions: ENTRY_CONDITIONS }));
    return this.#views.get(kind);
  }
}
