// @ts-check

import { Sources } from 'pimpinela-core/Sources.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';
import { Deletion } from './Deletion.js';
import { References } from './References.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
import { StoreWrite } from 'pimpinela-core/StoreWrite.js';
import { StoreError } from 'pimpinela-core/StoreError.js';

/**
 * Writes to a master validating what comes in: correct what is yours, create an entry that comes from no
 * provider, add sources to `sources` without removing those already there, merge duplicates and delete what nothing links. It is the base of the other
 * editors, which add their fields and what hangs from each one. It paints nothing: the screen is `MasterEditorView`.
 *
 * It works on the json as it is, without going through the class, so as not to lose anything it does not know. The repository is the usual one:
 * `getMaster(kind)` and `write(name, data)`.
 */
export class MasterEditor {
  /** The free texts of all entries */
  static TEXTS = /** @type {const} */ (['name', 'notes']);

  /** @type {MasterEditor.Stores} */
  repo;

  /** @type {string} */
  kind;

  /** @type {string[]} */
  texts;

  /** The texts without which an entry is worthless: emptying them is an error */
  /** @type {string[]} */
  required;

  /** Whether a new entry carries `survey` as a source (that of an organizer has no `sources`) */
  /** @type {boolean} */
  sources;

  /** Who points to whom: merge and delete come from here. An application gives it the table with its own things */
  /** @type {References} */
  links = new References();

  /** @type {() => string} */
  #newId;

  /**
   * @param {MasterEditor.Stores} repo
   * @param {string} kind The kind of the master, as `getMaster` asks for it: `organizations`, `teams`
   * @param {{texts?: string[], required?: string[], newId?: () => string, sources?: boolean}} [options] The texts it admits, the required ones, how an id is made up and whether it keeps sources
   */
  constructor(repo, kind, { texts = [...MasterEditor.TEXTS], required = [], newId = MasterEditor.randomId, sources = true } = {}) {
    this.sources = sources;
    this.repo = repo;
    this.kind = kind;
    this.texts = texts;
    this.required = required;
    this.#newId = newId;
  }

  /** @returns {string} Eight random characters (like `Identities.randomId`, which is outside this library) */
  static randomId() {
    return [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /** @returns {Promise<any[]>} The entries, by name */
  async list() {
    const entries = await StoreQuery.all(this.repo.storeOf(this.kind));
    return entries.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'es'));
  }

  /**
   * Changes what is passed of an entry. An empty value removes it; what does not come is not touched.
   *
   * @param {string} id
   * @param {MasterEditor.Values} values
   * @returns {Promise<any>} The entry, already saved
   */
  async save(id, values) {
    const store = this.repo.storeOf(this.kind);
    // If someone else changes the list between reading and writing (`stateMismatch`), it is read again: two `save` in a row do not overwrite each other
    for (let attempt = 0; attempt < StoreWrite.TRIES; attempt++) {
      const { state, list } = await store.get({ ids: [id] });
      if (!list.length) throw new Error(`No hay ninguna entrada ${id}`);
      const entry = structuredClone(list[0]);
      await this.apply(entry, values);
      const patch = StoreWrite.patchOf(list[0], entry);
      if (!Object.keys(patch).length) return entry;
      try {
        StoreWrite.check(await store.set({ ifInState: state, update: { [id]: patch } }));
        return entry;
      } catch (error) {
        if (!(error instanceof StoreError && error.type === 'stateMismatch')) throw error;
      }
    }
    throw new Error('La lista no deja de cambiar');
  }

  /**
   * Creates an entry by hand: its own id, with `survey` as the only source.
   *
   * @param {MasterEditor.Values} values
   * @returns {Promise<any>}
   */
  async create(values) {
    const entry = { id: '' };
    await this.apply(entry, values, { creating: true });
    // You are the origin of a hand-made entry: what you note down stays as the `survey` source, and what is above can be changed without losing it
    if (this.sources) entry.sources = [this.surveyOf(entry), ...(entry.sources ?? [])];

    // A kind of entries is a part of the collection: what is new takes its role, as when writing it whole (`withKind`)
    const stored = OrganizationsEntry.rolesOf(this.kind) ? OrganizationsEntry.withKind([], this.kind, [entry])[0] : entry;
    // An id that is already taken does not go in (`invalidProperties` on `id`): another one is tried
    const store = this.repo.storeOf(this.kind);
    for (let attempt = 0; attempt < StoreWrite.TRIES * 20; attempt++) {
      entry.id = stored.id = this.#newId();
      const { created, notCreated } = await store.set({ create: { new: stored } });
      // The store may give another id than the requested one (that of its engine): the one that comes back counts
      if (created?.new) { entry.id = created.new.id; return entry; }
      if (!notCreated.new.properties?.includes('id')) StoreWrite.check({ notCreated });
    }
    throw new Error('No se ha podido inventar un id libre');
  }

  /**
   * @param {Record<string, any>} entry
   * @returns {Sources.Source} The source of what was noted by hand
   */
  surveyOf(entry) {
    return Sources.clean({ provider: Sources.SURVEY, name: entry.name });
  }

  /**
   * Merges a duplicate into another entry: the one that leaves gives the one that stays its sources and what the other lacks, and everything that
   * named it now names the one that stays (`links`). What belongs to the one that stays always rules.
   *
   * @param {string} keepId The one that stays
   * @param {string} dropId The one that leaves
   * @returns {Promise<Record<string, any> & {files: string[]}>} What was changed
   */
  async merge(keepId, dropId) {
    if (keepId === dropId) throw new Error('Hay que elegir otra entrada');
    /** @type {Record<string, any> & {files: string[]}} */
    const summary = { files: [] };
    await this.put(summary, this.kind, entries => {
      const keep = entries.find(e => e.id === keepId);
      const drop = entries.find(e => e.id === dropId);
      if (!keep || !drop) throw new Error('No encuentro alguna de las dos entradas');

      for (const [key, value] of Object.entries(drop)) {
        if (!['sources', 'id'].includes(key) && keep[key] === undefined) keep[key] = value;
      }
      const sources = Sources.join(keep.sources ?? [], drop.sources ?? []);
      if (sources.length) keep.sources = sources;
      return entries.filter(e => e.id !== dropId);
    });
    await this.links.rename(this.repo, this.kind, keepId, dropId, summary);
    return summary;
  }

  /**
   * What prevents deleting an entry from outside the memberships (`links`): matches, files. An application adds its own here.
   *
   * @param {string} id
   * @returns {Promise<MasterEditor.Reference[]>}
   */
  ownBlockers(id) {
    return this.links.count(this.repo, this.kind, id);
  }

  /**
   * Everything needed to confirm a deletion, according to the policy (`links.policy`): what goes, what is let go, what prevents it (`blocked`) and what
   * awaits a decision (`pending`). It changes nothing.
   *
   * @param {string} id
   * @param {Record<string, boolean>} [decisions] By id, what was decided of what is asked (`Deletion.plan`)
   * @returns {Promise<Deletion.Plan>}
   */
  async plan(id, decisions = {}) {
    const plan = await new Deletion(this.repo, this.links).plan(this.kind, id, decisions);
    plan.blocked.unshift(...await this.ownBlockers(id));
    return plan;
  }

  /**
   * @param {string} id
   * @returns {Promise<MasterEditor.Reference[]>} What prevents deleting it; empty, it can be
   */
  async references(id) {
    return (await this.plan(id)).blocked;
  }

  /**
   * @param {MasterEditor.Reference[]} references
   * @returns {string} «3 pertenencias, 1 sede»
   */
  static describe(references) {
    return references.map(r => `${r.count} ${r.count === 1 ? r.one : r.many}`).join(', ');
  }

  /**
   * Deletes an entry with what its policy says (`DeletionPolicy`). If something prevents it nothing is touched and the error says what (and that it can be merged with another).
   *
   * @param {string} id
   * @param {Record<string, boolean>} [decisions] By id, what was decided of what is asked: `false` leaves it and `true` deletes it; what is asked and not decided, stays
   * @returns {Promise<Record<string, any> & {files: string[]}>} What was changed
   */
  async remove(id, decisions = {}) {
    if (!await StoreQuery.one(this.repo.storeOf(this.kind), id)) throw new Error('No encuentro esa entrada');
    const plan = await this.plan(id, decisions);
    if (plan.blocked.length) throw new Error(`No se puede borrar: ${MasterEditor.describe(plan.blocked)}. Se puede fundir con otra.`);

    /** @type {Record<string, any> & {files: string[]}} */
    const summary = { files: [] };
    await new Deletion(this.repo, this.links).removeRelations(plan, summary);
    for (const { kind, id: each } of plan.goes) {
      await this.links.clean(this.repo, kind, each, summary);
      await this.put(summary, kind, entries => entries.filter(e => e.id !== each));
    }
    return summary;
  }

  /**
   * @param {Record<string, any>} entry
   * @returns {boolean} Whether it has the pin set
   */
  isPinned(entry) {
    return OrganizationsEntry.isPinned(entry);
  }

  /**
   * What goes away with an entry when deleting it, to say so before deleting: what is inside, by kind, and its files.
   *
   * @param {string} id
   * @returns {Promise<MasterEditor.Reference[]>} Empty, only it goes
   */
  async carried(id) {
    return new Deletion(this.repo, this.links).carried(await this.plan(id));
  }

  /**
   * Changes a master and notes it among the changed ones.
   *
   * @param {{files: string[]}} summary
   * @param {string} kind
   * @param {(entries: any[]) => any[]} change The current list, and the one that remains
   */
  async put(summary, kind, change) {
    await OrganizationsEntry.changeKind(this.repo.storeOf(kind), kind, change);
    summary.files.push(kind);
  }

  /**
   * What each kind changes besides the texts and the sources. It is called with the entry already clean of `sources`.
   *
   * @param {Record<string, any>} entry It is changed
   * @param {MasterEditor.Values} values
   * @param {{creating?: boolean}} [options]
   * @returns {Promise<void>}
   */
  async applyOwn(entry, values, options) {}

  /**
   * @param {Record<string, any>} entry
   * @param {MasterEditor.Values} values
   * @param {{creating?: boolean}} [options]
   */
  async apply(entry, values, options = {}) {
    for (const key of this.texts) {
      if (!(key in values)) continue;
      const text = String(values[key] ?? '').trim();
      if (text) entry[key] = text;
      else if (this.required.includes(key)) throw new Error(`Falta ${key}`);
      else delete entry[key];
    }
    for (const key of this.required) {
      if (options.creating && !entry[key]) throw new Error(`Falta ${key}`);
    }

    // The whole list of sources, as whoever edits leaves it: those missing are removed and those that remain keep everything they carried. With none, there
    // is no `sources` left
    if ('sources' in values) {
      const kept = (values.sources ?? []).map(source => {
        if (!/^[a-z][a-z0-9_-]*$/.test(String(source.provider))) throw new Error(`"${source.provider}" no es un proveedor`);
        return Sources.clean({ ...source, ref: source.ref === '' ? undefined : source.ref, name: source.name === '' ? undefined : source.name });
      });
      if (kept.length) entry.sources = kept; else delete entry.sources;
    }

    // What another provider says about this entry, found by hand. It is added to the sources or completes the one that already had that id; those from
    // before are not touched
    const said = [
      ...Object.entries(values.refs ?? {}).map(([provider, ref]) => ({ provider, ref })),
      ...(values.source ? [values.source] : [])
    ];
    for (const { provider, ref, ...rest } of said) {
      if (!/^[a-z][a-z0-9_-]*$/.test(provider)) throw new Error(`"${provider}" no es un proveedor`);
      const id = String(ref ?? '').trim() || undefined;
      if (!id && !Object.keys(rest).length) continue;
      entry.sources = Sources.add(entry.sources ?? [], { provider, ref: id, ...rest });
    }

    // The pin, by hand only: set, or removed with false or null
    if ('pinned' in values) OrganizationsEntry.setValues(entry, OrganizationsEntry.PINNED, values.pinned ? [true] : []);

    await this.applyOwn(entry, values, options);
  }

  /**
   * @param {Record<string, any>} entry
   * @param {MasterEditor.Values} values Phones, emails and websites (`OrganizationsEntry.LISTS`): an empty list removes them
   */
  applyLists(entry, values) {
    for (const key of OrganizationsEntry.LISTS) {
      if (!(key in values)) continue;
      // What belongs to an application does not show in the form: it stays as it was
      const kept = key === 'additionalProperty' ? (entry[key] ?? []).filter(OrganizationsEntry.isExtension) : [];
      const list = [...OrganizationsEntry.valueList(values[key]), ...kept];
      if (list.length) entry[key] = list; else delete entry[key];
    }
  }

  /**
   * @param {Record<string, any>} entry
   * @param {MasterEditor.Values} values `color`: the main one (`OrganizationsEntry.setColor`); empty, they are removed and those from above are inherited again
   */
  applyColor(entry, values) {
    if ('color' in values) OrganizationsEntry.setColor(entry, values.color);
  }

  /**
   * @param {Record<string, any>} entry
   * @param {MasterEditor.Values} values `address`, with its parts (`OrganizationsEntry.ADDRESS`): what comes empty is removed
   */
  applyAddress(entry, values) {
    if (!('address' in values)) return;
    const address = Sources.clean(/** @type {any} */ (Object.fromEntries(OrganizationsEntry.ADDRESS.map(key => [key, String(values.address?.[key] ?? '').trim() || undefined]))));
    if (Object.keys(address).length) entry.address = address; else delete entry.address;
  }
}

/**
 * @typedef {object} MasterEditor.Reference What links to an entry and blocks its deletion
 * @property {string} [reason] If the policy gives it, why it blocks (`Deletion.Blocked`); what is outside the memberships does not say it
 * @property {number} count
 * @property {string} one How it is said if it is one («equipo»)
 * @property {string} many And if there are several («equipos»)
 */

/**
 * @typedef {object} MasterEditor.Values What can be changed of an entry; each kind also admits its own
 * @property {string} [name]
 * @property {string} [notes]
 * @property {string} [color] The main one, `#rrggbb`; empty removes its own (`OrganizationsEntry.setColor`)
 * @property {Sources.Source[]} [sources] The whole sources, as whoever edits leaves them: those that do not come are removed
 * @property {Record<string, string>} [refs] The id of the entry in a provider, found by hand, like `{osm: 'way/123'}`
 * @property {Sources.Source} [source] What that provider says (`{provider, ref, name...}`)
 * @property {any} [parentOrganization]
 * @property {any} [familyName]
 * @property {boolean | null} [pinned] The pin, by hand only: set, or removed with false or null (`DeletionPolicy`)
 */

/**
 * @typedef {object} MasterEditor.Stores What the editors of entries and memberships ask for: stores, without knowing where they are (a file, the network)
 * @property {(kind: string) => any} storeOf That master, or a kind of entries, as something that is queried (`get`, `query`, `set`, `changes`: `ListStore`)
 * @property {EventTarget} [changes] If it notifies (`change`) when something changes, the lists are repainted
 */

/**
 * @typedef {object} MasterEditor.Repo A `MasterEditor.Stores` that also reads and writes whole masters (from there comes `MasterStore`) and loose files
 * @property {(kind: string) => Promise<any[]>} getMaster
 * @property {(kind: string) => any} storeOf That master as something that is queried (`get`, `query`, `set`, `changes`: `ListStore`), to look up one thing without
 *   bringing it whole
 * @property {(kind: string, entries: any[]) => Promise<void>} saveMaster Where each master goes is known by whoever gives the repository: this library does not
 * @property {(kind: string, change: (entries: any[]) => any[] | void | Promise<any[] | void>) => Promise<void>} updateMaster Reads the master, lets `change` change it and writes what
 *   it returns (if it returns nothing, it does not write), with nobody writing between the read and the write: the editors change through here
 * @property {(name: string, change: (json: any) => any | Promise<any>) => Promise<void>} updateFile The same with a file that is not a master: `change` receives what was read (`null` if there is none) and returns what
 *   remains, or `undefined` to not write
 * @property {(name: string) => Promise<any>} read
 * @property {() => Promise<string[]>} names
 * @property {(name: string) => Promise<void>} [remove] Deletes a file: needed by what is cleaned along with its file (`cleans: 'file'`)
 */
