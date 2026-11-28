// @ts-check

import { StoreError } from 'pimpinela-core/StoreError.js';
import { Filter } from 'pimpinela-core/Filter.js';

/**
 * A part of a store as if it were a whole store: what meets a filter (the sites among the entries), with the same verbs. Whoever asks
 * about the sites does not see the rest nor can touch it: what does not meet it does not exist for them (`notFound`), and what they create has to meet it.
 *
 * It works with any adapter, because it only uses its verbs. The state is that of the whole store (`getState`), so it also changes with what does not belong to the part; and in
 * `changes`, of what was removed it cannot be known whether it belonged to the part: everything removed comes out.
 */
export class ViewStore {
  /** @type {any} */
  #store;

  /** @type {Filter.Any} */
  #filter;

  /** @type {Filter.Conditions} */
  #conditions;

  /**
   * @param {object} options
   * @param {any} options.store El almacen entero (`ListStore` u otro adaptador)
   * @param {Filter.Any} options.filter What the part meets
   * @param {Filter.Conditions} options.conditions The conditions of that filter, to look here at whether an object that is not there yet belongs to the part
   */
  constructor({ store, filter, conditions }) {
    this.#store = store;
    this.#filter = filter;
    this.#conditions = conditions;
    // It fails now, and not on first use, if the filter cannot be answered
    Filter.matcher(filter, conditions);
  }

  /** @returns {Promise<(item: any) => boolean>} Whether an object, existing or to be created, belongs to the part, according to the current list */
  async #belongs() {
    return Filter.matcher(this.#filter, this.#conditions, (await this.#store.get()).list);
  }

  /** @returns {Promise<string>} */
  getState() {
    return this.#store.getState();
  }

  /**
   * A single read of the store: the list, its state and what belongs to the part come from the same snapshot. Asking for the ids first and the records afterwards let
   * another write slip in between the two, and the state that came back was that of a list the response did not have.
   *
   * @param {{ids?: string[] | null, properties?: string[] | null}} [args]
   * @returns {Promise<{state: string, list: any[], notFound: string[]}>}
   */
  async get({ ids = null, properties = null } = {}) {
    const { state, list } = await this.#store.get();
    const belongs = Filter.matcher(this.#filter, this.#conditions, list);
    const byId = new Map(list.map((/** @type {any} */ item) => [item.id, item]));
    const mine = new Map(list.filter(belongs).map((/** @type {any} */ item) => [item.id, item]));
    const asked = ids ?? [...mine.keys()];
    const pick = (/** @type {any} */ item) => (properties === null ? item
      : Object.fromEntries(['id', ...properties].filter(name => Object.hasOwn(item, name)).map(name => [name, item[name]])));
    return {
      state,
      list: asked.filter(id => mine.has(id)).map(id => pick(mine.get(id))),
      notFound: [...asked.filter(id => !byId.has(id)), ...asked.filter(id => byId.has(id) && !mine.has(id))]
    };
  }

  /** @param {Record<string, any>} [args] Like those of the store @returns {Promise<any>} */
  query(args = {}) {
    return this.#store.query({ ...args, filter: args.filter ? { operator: 'AND', conditions: [this.#filter, args.filter] } : this.#filter });
  }

  /**
   * @param {{ifInState?: string | null, create?: Record<string, any> | null, update?: Record<string, Record<string, any>> | null, destroy?: string[] | null}} [args]
   * @returns {Promise<any>} Like that of the store; what does not belong to the part is not created (`invalidProperties`) nor changed nor removed (`notFound`)
   */
  async set({ ifInState = null, create = null, update = null, destroy = null } = {}) {
    /** @type {Record<string, StoreError.SetError>} */
    const [notCreated, notUpdated, notDestroyed] = [{}, {}, {}];
    const touched = [...Object.keys(update ?? {}), ...(destroy ?? [])];
    const mine = new Set(touched.length ? (await this.get({ ids: touched, properties: [] })).list.map(item => item.id) : []);

    const belongs = await this.#belongs();
    const creating = Object.fromEntries(Object.entries(create ?? {}).filter(([name, object]) => {
      if (belongs(object)) return true;
      notCreated[name] = StoreError.setError('invalidProperties', 'it is not one of these');
      return false;
    }));
    const updating = Object.fromEntries(Object.entries(update ?? {}).filter(([id]) => mine.has(id) || !(notUpdated[id] = StoreError.setError('notFound'))));
    const destroying = (destroy ?? []).filter(id => mine.has(id) || !(notDestroyed[id] = StoreError.setError('notFound')));

    const result = await this.#store.set({ ifInState, create: creating, update: updating, destroy: destroying });
    return {
      ...result,
      notCreated: { ...result.notCreated, ...notCreated }, notUpdated: { ...result.notUpdated, ...notUpdated }, notDestroyed: { ...result.notDestroyed, ...notDestroyed }
    };
  }

  /** @param {{sinceState: string, maxChanges?: number | null}} args @returns {Promise<any>} What was created and changed that belongs to the part; what was removed, all of it */
  async changes(args) {
    const result = await this.#store.changes(args);
    const alive = [...result.created, ...result.updated];
    const mine = new Set(alive.length ? (await this.get({ ids: alive, properties: [] })).list.map(item => item.id) : []);
    return { ...result, created: result.created.filter((/** @type {string} */ id) => mine.has(id)), updated: result.updated.filter((/** @type {string} */ id) => mine.has(id)) };
  }
}
