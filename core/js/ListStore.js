// @ts-check

import { StoreError } from './StoreError.js';
import { Patch } from './Patch.js';
import { Filter } from './Filter.js';
import { Journal } from './Journal.js';

/**
 * A kind of things (the entries and the memberships of contacts, the events and the calendars of events) that is queried, with the four JMAP verbs (RFC 8620) and their same arguments, responses and errors:
 *
 *   get({ ids, properties })                           those with those ids (or all), whole or only with those fields
 *   query({ filter, sort, position, limit })           the ids of those that match, in order and in chunks
 *   set({ ifInState, create, update, destroy })        create, change field by field and remove; each object goes in or not on its own
 *   changes({ sinceState })                            what was created, changed and removed since a state
 *
 * That is the contract: whoever uses it does not know what is underneath, and another adapter (SQL, CardDAV, LDAP, Odoo) gives the same with its engine. This is the one for what is
 * read and written whole, a list: a file, or memory (`ListStore.memory`). It searches by looking at the list, which is what there is; one that has an engine
 * that knows how to search, searches there.
 *
 * As in JMAP, there is no multi-object transaction: in a `set` some go in and others do not (`notCreated`, `notUpdated`, `notDestroyed` say why), and
 * none is left half done. The state belongs to the whole list, not to each object: `ifInState` fails if anything has changed.
 *
 * The state comes from what is stored (`Journal.fingerprint` of the list that is read), not from what this store has seen happen: any instance, or tab, that reads
 * the same list sees it the same, and a `set` compares it with the list that really exists when writing. Each response brings the state of the list that was read to
 * answer it. It is asked for with `getState()`.
 *
 * A list may also give a cheap `stamp` (a version stored with the data, the date of a file...): as long as it does not change, the whole list is not read again
 * on every question, the one from the last read is used (and its state).
 *
 * What has been changing (for `changes`) is kept by its `Journal`, which belongs to the list: two stores over the same list share theirs. Of a state it
 * has not seen (that of another tab, of another time) it does not know what changed: `cannotCalculateChanges`.
 *
 * Which fields can be sorted by (`sorts`) is a datum, like what can be filtered (`conditions`): this store has no schema and does not know which of the fields
 * of what is stored is sortable. Asking for another is `unsupportedSort` (RFC 8620, 5.5); without `sorts`, none can be sorted.
 *
 * An id in `create` is respected if it comes (this store does it), but whoever creates must always use the one that comes back in `created`: a store whose ids are set by
 * its engine (Odoo, LDAP) may ignore or reject it. An id in `update` and in `destroy` at once: the change is not made (`willDestroy`) and the deletion is.
 *
 * What this one does not do yet: `queryChanges` (`canCalculateChanges` is always false), permissions, and remembering the changes from before it was created (to a
 * `sinceState` it has not seen it answers `cannotCalculateChanges`, and whoever asks reads everything again, as JMAP says).
 */
export class ListStore {
  /**
   * A list in memory, for tests or for what is not stored.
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

  /** @type {(object: any, before?: any) => string[]} */
  #check;

  /** @type {(object: any, before?: any) => any} */
  #prepare;

  /** @type {Journal} */
  #journal;

  /** The last read, as long as the list says with its `stamp` that it has not changed @type {{stamp: string, list: any[], state: string} | null} */
  #cache = null;

  /**
   * @param {object} options
   * @param {ListStore.List} options.list The list underneath: it is read whole and changed in one turn (`update`, like `Repository.updateMaster`)
   * @param {Filter.Conditions} [options.conditions] What can be asked when searching (`Conditions.js`)
   * @param {readonly string[]} [options.sorts] The fields that can be sorted by when searching (`Conditions.js`); without them, none
   * @param {() => string} [options.newId] The id of what is created without one
   * @param {(object: any, before?: any) => string[]} [options.check] The fields that are wrong in an object about to be stored; none, it is fine. It also gets the object as it was
   *   (`before`, nothing on create), so that it can refuse the fields that only the store changes
   * @param {(object: any, before?: any) => any} [options.prepare] What the store adds to an object that passed `check` before keeping it (the fields it sets itself, like a creation
   *   date or a default); it returns the object to keep, and gets the one it was (`before`, nothing on create). It is not called for what is refused
   * @param {Journal} [options.journal] What has been changing in that list; the same for all stores looking at it. Without it, one of its own, which only knows
   *   what is changed through here
   */
  constructor({ list, conditions = {}, sorts = [], newId = () => crypto.randomUUID(), check = () => [], prepare = object => object, journal = new Journal() }) {
    this.#list = list;
    this.#conditions = conditions;
    this.#sorts = sorts;
    this.#newId = newId;
    this.#check = check;
    this.#prepare = prepare;
    this.#journal = journal;
  }

  /**
   * The list as it is now with its state: from the same read, so the state belongs to what is returned and not to another list that someone else wrote in the meantime.
   *
   * @returns {Promise<{list: any[], state: string}>} The list is shared (it may be that of the previous read): whoever receives it does not change it
   */
  async #snapshot() {
    const stamp = this.#list.stamp ? await this.#list.stamp() : null;
    if (stamp !== null && this.#cache?.stamp === stamp) return this.#cache;
    // If it is written between the stamp and the read, the list is newer than its stamp and next time it is read again: never the other way round
    const list = await this.#list.read();
    const state = Journal.fingerprint(list);
    this.#journal.observe(state);
    this.#cache = stamp === null ? null : { stamp, list, state };
    return { list, state };
  }

  /** @returns {Promise<string>} Where it stands: it changes with each thing that is created, changed or removed, and it is the same for whoever reads the same list */
  async getState() {
    return (await this.#snapshot()).state;
  }

  /**
   * @param {{ids?: string[] | null, properties?: string[] | null}} [args] Without `ids`, all; without `properties`, whole (the `id` always comes)
   * @returns {Promise<{state: string, list: any[], notFound: string[]}>} In the order asked; those that do not exist, in `notFound`
   */
  async get({ ids = null, properties = null } = {}) {
    const { list: all, state } = await this.#snapshot();
    const byId = new Map(all.map(item => [item.id, item]));
    const found = ids === null ? all : ids.filter(id => byId.has(id)).map(id => byId.get(id));
    const pick = (/** @type {any} */ item) => (properties === null ? item
      : Object.fromEntries(['id', ...properties].filter(name => Object.hasOwn(item, name)).map(name => [name, item[name]])));
    return { state, list: structuredClone(found.map(pick)), notFound: ids === null ? [] : ids.filter(id => !byId.has(id)) };
  }

  /**
   * @param {object} [args]
   * @param {Filter.Any | null} [args.filter]
   * @param {{property: string, isAscending?: boolean}[] | null} [args.sort] By those fields, the first one rules; with nothing, as they are stored
   * @param {number} [args.position] From which (0 the first; negative, counting from the end)
   * @param {string | null} [args.anchor] Or from the one with that id (and then `position` does not count), moved `anchorOffset`
   * @param {number} [args.anchorOffset]
   * @param {number | null} [args.limit] How many at most
   * @param {boolean} [args.calculateTotal] Whether you want to know how many match in total
   * @returns {Promise<{queryState: string, canCalculateChanges: false, position: number, ids: string[], total?: number}>}
   * @throws {StoreError} `unsupportedFilter`, `unsupportedSort` (a field that is not in `sorts`), `anchorNotFound`, `invalidArguments`
   */
  async query({ filter = null, sort = null, position = 0, anchor = null, anchorOffset = 0, limit = null, calculateTotal = false } = {}) {
    // The whole filter is checked before looking at any object, but the whole-list conditions need to read it first
    const { list: all, state: queryState } = await this.#snapshot();
    const matches = Filter.matcher(filter, this.#conditions, all);
    if (limit !== null && (!Number.isInteger(limit) || limit < 0)) throw new StoreError('invalidArguments', 'limit');
    if (sort !== null && !(Array.isArray(sort) && sort.every(by => typeof by?.property === 'string'))) throw new StoreError('unsupportedSort');
    const unsorted = sort?.find(by => !this.#sorts.includes(by.property));
    if (unsorted) throw new StoreError('unsupportedSort', `property ${unsorted.property}`);

    const items = all.filter(matches);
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

  /** What the field does not say goes last; numbers, as numbers; the rest, as text in its language */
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
   * Creates, changes and removes, all in one turn of the list. Each object on its own: the one that cannot comes back with its why and the others go on.
   *
   * @param {object} [args]
   * @param {string | null} [args.ifInState] Only if the list is still in that state
   * @param {Record<string, any> | null} [args.create] What is new, by a name given by whoever calls; the real id comes back in `created`. If it carries `id` it is respected (another store may not do it: the one in `created` is used)
   * @param {Record<string, Record<string, any>> | null} [args.update] By id, the change field by field (`Patch`)
   * @param {string[] | null} [args.destroy] If an id is also in `update`, the change comes back in `notUpdated` as `willDestroy`
   * @returns {Promise<{oldState: string, newState: string, created: Record<string, {id: string}>, updated: Record<string, null>, destroyed: string[],
   *   notCreated: Record<string, StoreError.SetError>, notUpdated: Record<string, StoreError.SetError>, notDestroyed: Record<string, StoreError.SetError>}>}
   * @throws {StoreError} `stateMismatch`
   */
  async set({ ifInState = null, create = null, update = null, destroy = null } = {}) {
    /** @type {any} */
    const result = { created: {}, updated: {}, destroyed: [], notCreated: {}, notUpdated: {}, notDestroyed: {} };
    let mismatch = false;
    /** @type {any} */
    let written = null;

    await this.#list.update(list => {
      // The state is that of the list that really exists when writing, not that of what was read before
      result.oldState = Journal.fingerprint(list);
      this.#journal.observe(result.oldState);
      if (ifInState !== null && ifInState !== result.oldState) { mismatch = true; return undefined; }
      const byId = new Map(list.map(item => [item.id, item]));

      for (const [name, given] of Object.entries(create ?? {})) {
        const object = { ...structuredClone(given), id: given?.id ?? this.#newId() };
        const wrong = byId.has(object.id) ? ['id'] : this.#check(object, undefined);
        if (wrong.length) { result.notCreated[name] = StoreError.setError('invalidProperties', undefined, wrong); continue; }
        byId.set(object.id, this.#prepare(object, undefined));
        result.created[name] = { id: object.id };
      }

      const dying = new Set(destroy ?? []);
      for (const [id, patch] of Object.entries(update ?? {})) {
        if (dying.has(id)) { result.notUpdated[id] = StoreError.setError('willDestroy'); continue; }
        const current = byId.get(id);
        if (!current) { result.notUpdated[id] = StoreError.setError('notFound'); continue; }
        try {
          const changed = Patch.apply(current, patch);
          const wrong = changed.id !== id ? ['id'] : this.#check(changed, current);
          if (wrong.length) { result.notUpdated[id] = StoreError.setError('invalidProperties', undefined, wrong); continue; }
          byId.set(id, this.#prepare(changed, current));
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
      if (changed) written = [...byId.values()];
      return written ?? undefined;
    });

    this.#cache = null;
    if (mismatch) throw new StoreError('stateMismatch');
    // If it finds out by itself what changes in the list, it already knows
    if (!this.#journal.told) {
      this.#journal.record(Object.values(result.created).map((/** @type {{id: string}} */ o) => o.id), 'created');
      this.#journal.record(Object.keys(result.updated), 'updated');
      this.#journal.record(result.destroyed, 'destroyed');
    }
    result.newState = written ? Journal.fingerprint(written) : result.oldState;
    this.#journal.observe(result.newState);
    return result;
  }

  /**
   * @param {{sinceState: string, maxChanges?: number | null}} args
   * @returns {Promise<{oldState: string, newState: string, hasMoreChanges: boolean, created: string[], updated: string[], destroyed: string[]}>} Each id
   *   once, as it was and as it is left: what was created and removed in between does not show up. With `maxChanges`, up to there: keep asking from `newState`
   * @throws {StoreError} `cannotCalculateChanges` if the state is not from this time: everything has to be read
   */
  async changes({ sinceState, maxChanges = null }) {
    return this.#journal.since(sinceState, await this.getState(), maxChanges);
  }
}

/**
 * @typedef {object} ListStore.List A list that is read and written whole
 * @property {() => Promise<any[]>} read
 * @property {() => string | Promise<string>} [stamp] Something cheap that changes whenever the list changes (a version stored with the data): if it is the same, it is not read again
 * @property {(change: (list: any[]) => any[] | void | Promise<any[] | void>) => Promise<void>} update Reads and writes in the same turn: `change` receives the
 *   current list and returns the one that remains; returning nothing, nothing is written
 */
