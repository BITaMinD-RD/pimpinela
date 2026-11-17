// @ts-check

import { StoreError } from './StoreError.js';
import { Filter } from './Filter.js';

/**
 * Una parte de un almacen como si fuera un almacen entero: lo que cumple un filtro (las sedes entre las entradas), con los mismos verbos. Quien pregunta
 * por las sedes no ve lo demas ni puede tocarlo: lo que no cumple, para el no existe (`notFound`), y lo que crea tiene que cumplir.
 *
 * Sirve con cualquier adaptador, porque solo usa sus verbos. El estado es el del almacen entero (`getState`), asi que cambia tambien con lo que no es de la parte; y en
 * `changes`, de lo quitado no se puede saber si era de la parte: sale todo lo quitado.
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
   * @param {Filter.Any} options.filter Lo que cumple la parte
   * @param {Filter.Conditions} options.conditions Las condiciones de ese filtro, para mirar aqui si un objeto que aun no esta es de la parte
   */
  constructor({ store, filter, conditions }) {
    this.#store = store;
    this.#filter = filter;
    this.#conditions = conditions;
    // Falla ya, y no al primer uso, si el filtro no se sabe contestar
    Filter.matcher(filter, conditions);
  }

  /** @returns {Promise<(item: any) => boolean>} Si un objeto, este o por crear, es de la parte, segun la lista de ahora */
  async #belongs() {
    return Filter.matcher(this.#filter, this.#conditions, (await this.#store.get()).list);
  }

  /** @returns {Promise<string>} */
  getState() {
    return this.#store.getState();
  }

  /**
   * Una sola lectura del almacen: la lista, su estado y lo que es de la parte salen de la misma foto. Preguntar antes los ids y despues las fichas dejaba
   * que otra escritura se colara entre las dos, y el estado que volvia era el de una lista que la respuesta no tenia.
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

  /** @param {Record<string, any>} [args] Como los del almacen @returns {Promise<any>} */
  query(args = {}) {
    return this.#store.query({ ...args, filter: args.filter ? { operator: 'AND', conditions: [this.#filter, args.filter] } : this.#filter });
  }

  /**
   * @param {{ifInState?: string | null, create?: Record<string, any> | null, update?: Record<string, Record<string, any>> | null, destroy?: string[] | null}} [args]
   * @returns {Promise<any>} Como el del almacen; lo que no es de la parte no se crea (`invalidProperties`) ni se cambia ni se quita (`notFound`)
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

  /** @param {{sinceState: string, maxChanges?: number | null}} args @returns {Promise<any>} Lo creado y lo cambiado que es de la parte; lo quitado, todo */
  async changes(args) {
    const result = await this.#store.changes(args);
    const alive = [...result.created, ...result.updated];
    const mine = new Set(alive.length ? (await this.get({ ids: alive, properties: [] })).list.map(item => item.id) : []);
    return { ...result, created: result.created.filter((/** @type {string} */ id) => mine.has(id)), updated: result.updated.filter((/** @type {string} */ id) => mine.has(id)) };
  }
}
