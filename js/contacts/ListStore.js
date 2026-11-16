// @ts-check

import { StoreError } from './StoreError.js';
import { Patch } from './Patch.js';
import { Filter } from './Filter.js';
import { Journal } from './Journal.js';

/**
 * Un tipo de cosas (las entradas, las pertenencias) al que se le pregunta, con los cuatro verbos de JMAP (RFC 8620) y sus mismos argumentos, respuestas y errores:
 *
 *   get({ ids, properties })                           las que tienen esos ids (o todas), enteras o solo con esos campos
 *   query({ filter, sort, position, limit })           los ids de las que cumplen, en orden y por trozos
 *   set({ ifInState, create, update, destroy })        crear, cambiar campo a campo y quitar; cada objeto entra o no entra por separado
 *   changes({ sinceState })                            que se ha creado, cambiado y quitado desde un estado
 *
 * Ese es el contrato: quien lo usa no sabe que hay debajo, y otro adaptador (SQL, CardDAV, LDAP, Odoo) da lo mismo con su motor. Este es el de lo que
 * se lee y se escribe entero, una lista: un fichero, o la memoria (`ListStore.memory`). Busca mirando la lista, que es lo que hay; el que tenga un motor
 * que sepa buscar, busca alli.
 *
 * Como en JMAP, no hay transaccion de varios objetos: en un `set` unos entran y otros no (`notCreated`, `notUpdated`, `notDestroyed` dicen por que), y
 * ninguno queda a medias. El estado (`state`) es de la lista entera, no de cada objeto: `ifInState` falla si ha cambiado cualquier cosa.
 *
 * Lo que ha ido cambiando lo lleva su `Journal`, que es de la lista: dos almacenes sobre la misma lista comparten el suyo.
 *
 * Por que campos se puede ordenar (`sorts`) es un dato, como lo que se puede filtrar (`conditions`): este almacen no tiene esquema y no sabe cual de los campos
 * de lo guardado es ordenable. Pedir otro es `unsupportedSort` (RFC 8620, 5.5); sin `sorts`, ninguno se puede ordenar.
 *
 * Un id en `create` se respeta si viene (este almacen lo hace), pero quien crea tiene que usar siempre el que vuelve en `created`: un almacen cuyos ids pone
 * su motor (Odoo, LDAP) puede ignorarlo o rechazarlo. Un id en `update` y en `destroy` a la vez: el cambio no se hace (`willDestroy`) y el borrado si.
 *
 * Lo que este no hace todavia: `queryChanges` (`canCalculateChanges` es siempre false), permisos, y recordar los cambios de antes de crearse (a un
 * `sinceState` de otra vez contesta `cannotCalculateChanges`, y quien pregunta lo lee todo de nuevo, como manda JMAP).
 */
export class ListStore {
  /**
   * Una lista en memoria, para pruebas o para lo que no se guarda.
   *
   * @param {any[]} [items]
   * @returns {ListStore.List}
   */
  static memory(items = []) {
    let list = structuredClone(items);
    return {
      read: async () => structuredClone(list),
      update: async change => {
        const next = await change(structuredClone(list));
        if (next) list = next;
      }
    };
  }

  /** @type {ListStore.List} */
  #list;

  /** @type {Filter.Conditions} */
  #conditions;

  /** @type {readonly string[]} */
  #sorts;

  /** @type {() => string} */
  #newId;

  /** @type {(object: any) => string[]} */
  #check;

  /** @type {Journal} */
  #journal;

  /**
   * @param {object} options
   * @param {ListStore.List} options.list La lista de debajo: se lee entera y se cambia en una vuelta (`update`, como `Repository.updateMaster`)
   * @param {Filter.Conditions} [options.conditions] Lo que se puede preguntar al buscar (`Conditions.js`)
   * @param {readonly string[]} [options.sorts] Los campos por los que se puede ordenar al buscar (`Conditions.js`); sin ellos, ninguno
   * @param {() => string} [options.newId] El id de lo que se crea sin el
   * @param {(object: any) => string[]} [options.check] Los campos que estan mal de un objeto que se va a guardar; ninguno, vale
   * @param {Journal} [options.journal] Lo que ha ido cambiando en esa lista; el mismo para todos los almacenes que la miren. Sin el, uno suyo, que solo sabe
   *   lo que se cambia por aqui
   */
  constructor({ list, conditions = {}, sorts = [], newId = () => crypto.randomUUID(), check = () => [], journal = new Journal() }) {
    this.#list = list;
    this.#conditions = conditions;
    this.#sorts = sorts;
    this.#newId = newId;
    this.#check = check;
    this.#journal = journal;
  }

  /** @returns {string} Por donde va: cambia con cada cosa que se crea, se cambia o se quita */
  get state() {
    return this.#journal.state;
  }

  /**
   * @param {{ids?: string[] | null, properties?: string[] | null}} [args] Sin `ids`, todas; sin `properties`, enteras (el `id` viene siempre)
   * @returns {Promise<{state: string, list: any[], notFound: string[]}>} En el orden pedido; las que no existen, en `notFound`
   */
  async get({ ids = null, properties = null } = {}) {
    const all = await this.#list.read();
    const state = this.state;
    const byId = new Map(all.map(item => [item.id, item]));
    const found = ids === null ? all : ids.filter(id => byId.has(id)).map(id => byId.get(id));
    const pick = (/** @type {any} */ item) => (properties === null ? item
      : Object.fromEntries(['id', ...properties].filter(name => Object.hasOwn(item, name)).map(name => [name, item[name]])));
    return { state, list: structuredClone(found.map(pick)), notFound: ids === null ? [] : ids.filter(id => !byId.has(id)) };
  }

  /**
   * @param {object} [args]
   * @param {Filter.Any | null} [args.filter]
   * @param {{property: string, isAscending?: boolean}[] | null} [args.sort] Por esos campos, el primero manda; sin nada, como estan guardadas
   * @param {number} [args.position] Desde cual (0 la primera; negativo, contando desde el final)
   * @param {string | null} [args.anchor] O desde la que tiene ese id (y entonces `position` no cuenta), movida `anchorOffset`
   * @param {number} [args.anchorOffset]
   * @param {number | null} [args.limit] Cuantas como mucho
   * @param {boolean} [args.calculateTotal] Si se quiere saber cuantas cumplen en total
   * @returns {Promise<{queryState: string, canCalculateChanges: false, position: number, ids: string[], total?: number}>}
   * @throws {StoreError} `unsupportedFilter`, `unsupportedSort` (un campo que no esta en `sorts`), `anchorNotFound`, `invalidArguments`
   */
  async query({ filter = null, sort = null, position = 0, anchor = null, anchorOffset = 0, limit = null, calculateTotal = false } = {}) {
    // Se comprueba el filtro entero antes de mirar ningun objeto, pero las condiciones de lista entera necesitan leerla antes
    const all = await this.#list.read();
    const matches = Filter.matcher(filter, this.#conditions, all);
    if (limit !== null && (!Number.isInteger(limit) || limit < 0)) throw new StoreError('invalidArguments', 'limit');
    if (sort !== null && !(Array.isArray(sort) && sort.every(by => typeof by?.property === 'string'))) throw new StoreError('unsupportedSort');
    const unsorted = sort?.find(by => !this.#sorts.includes(by.property));
    if (unsorted) throw new StoreError('unsupportedSort', `property ${unsorted.property}`);

    const items = all.filter(matches);
    const queryState = this.state;
    if (sort?.length) items.sort((a, b) => ListStore.#compare(a, b, sort));
    const ids = items.map(item => item.id);

    let start = position < 0 ? Math.max(0, ids.length + position) : Math.min(position, ids.length);
    if (anchor !== null) {
      const at = ids.indexOf(anchor);
      if (at < 0) throw new StoreError('anchorNotFound');
      start = Math.min(Math.max(0, at + anchorOffset), ids.length);
    }
    return {
      queryState, canCalculateChanges: false, position: start,
      ids: ids.slice(start, limit === null ? undefined : start + limit),
      ...(calculateTotal && { total: ids.length })
    };
  }

  /** Lo que no dice el campo va detras; los numeros, como numeros; lo demas, como texto en su idioma */
  static #compare(/** @type {any} */ a, /** @type {any} */ b, /** @type {{property: string, isAscending?: boolean}[]} */ sort) {
    for (const { property, isAscending = true } of sort) {
      const [x, y] = [a[property], b[property]];
      if (x === y) continue;
      if (x === undefined || x === null) return 1;
      if (y === undefined || y === null) return -1;
      const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' });
      if (order) return isAscending ? order : -order;
    }
    return 0;
  }

  /**
   * Crea, cambia y quita, todo en una vuelta de la lista. Cada objeto por separado: el que no puede, vuelve con su porque y los demas siguen.
   *
   * @param {object} [args]
   * @param {string | null} [args.ifInState] Solo si la lista sigue en ese estado
   * @param {Record<string, any> | null} [args.create] Lo nuevo, por un nombre que le pone quien llama; el id de verdad vuelve en `created`. Si trae `id` se respeta (otro almacen puede no hacerlo: se usa el de `created`)
   * @param {Record<string, Record<string, any>> | null} [args.update] Por id, el cambio campo a campo (`Patch`)
   * @param {string[] | null} [args.destroy] Si un id esta tambien en `update`, el cambio vuelve en `notUpdated` como `willDestroy`
   * @returns {Promise<{oldState: string, newState: string, created: Record<string, {id: string}>, updated: Record<string, null>, destroyed: string[],
   *   notCreated: Record<string, StoreError.SetError>, notUpdated: Record<string, StoreError.SetError>, notDestroyed: Record<string, StoreError.SetError>}>}
   * @throws {StoreError} `stateMismatch`
   */
  async set({ ifInState = null, create = null, update = null, destroy = null } = {}) {
    /** @type {any} */
    const result = { created: {}, updated: {}, destroyed: [], notCreated: {}, notUpdated: {}, notDestroyed: {} };
    let mismatch = false;

    await this.#list.update(list => {
      result.oldState = this.state;
      if (ifInState !== null && ifInState !== result.oldState) { mismatch = true; return undefined; }
      const byId = new Map(list.map(item => [item.id, item]));

      for (const [name, given] of Object.entries(create ?? {})) {
        const object = { ...structuredClone(given), id: given?.id ?? this.#newId() };
        const wrong = byId.has(object.id) ? ['id'] : this.#check(object);
        if (wrong.length) { result.notCreated[name] = StoreError.setError('invalidProperties', undefined, wrong); continue; }
        byId.set(object.id, object);
        result.created[name] = { id: object.id };
      }

      const dying = new Set(destroy ?? []);
      for (const [id, patch] of Object.entries(update ?? {})) {
        if (dying.has(id)) { result.notUpdated[id] = StoreError.setError('willDestroy'); continue; }
        const current = byId.get(id);
        if (!current) { result.notUpdated[id] = StoreError.setError('notFound'); continue; }
        try {
          const changed = Patch.apply(current, patch);
          const wrong = changed.id !== id ? ['id'] : this.#check(changed);
          if (wrong.length) { result.notUpdated[id] = StoreError.setError('invalidProperties', undefined, wrong); continue; }
          byId.set(id, changed);
          result.updated[id] = null;
        } catch (error) {
          if (!(error instanceof StoreError)) throw error;
          result.notUpdated[id] = StoreError.setError(error.type, error.message);
        }
      }

      for (const id of destroy ?? []) {
        if (!byId.delete(id)) { result.notDestroyed[id] = StoreError.setError('notFound'); continue; }
        result.destroyed.push(id);
      }

      const changed = Object.keys(result.created).length + Object.keys(result.updated).length + result.destroyed.length;
      return changed ? [...byId.values()] : undefined;
    });

    if (mismatch) throw new StoreError('stateMismatch');
    // Si se entera el solo de lo que cambia en la lista, ya lo sabe
    if (!this.#journal.told) {
      this.#journal.record(Object.values(result.created).map((/** @type {{id: string}} */ o) => o.id), 'created');
      this.#journal.record(Object.keys(result.updated), 'updated');
      this.#journal.record(result.destroyed, 'destroyed');
    }
    result.newState = this.state;
    return result;
  }

  /**
   * @param {{sinceState: string, maxChanges?: number | null}} args
   * @returns {Promise<{oldState: string, newState: string, hasMoreChanges: boolean, created: string[], updated: string[], destroyed: string[]}>} Cada id una
   *   vez, por como estaba y como queda: lo creado y quitado entre medias no sale. Con `maxChanges`, hasta ahi: se sigue preguntando desde `newState`
   * @throws {StoreError} `cannotCalculateChanges` si el estado no es de esta vez: hay que leerlo todo
   */
  async changes({ sinceState, maxChanges = null }) {
    return this.#journal.since(sinceState, maxChanges);
  }
}

/**
 * @typedef {object} ListStore.List Una lista que se lee y se escribe entera
 * @property {() => Promise<any[]>} read
 * @property {(change: (list: any[]) => any[] | void | Promise<any[] | void>) => Promise<void>} update Lee y escribe en la misma vuelta: `change` recibe la
 *   lista de ahora y devuelve la que queda; sin devolver nada, no se escribe
 */
