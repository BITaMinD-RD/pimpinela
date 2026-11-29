// @ts-check

import { OrganizationsEntry } from './OrganizationsEntry.js';
import { DeletionPolicy } from './DeletionPolicy.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
/** @import { MasterEditor } from './MasterEditor.js' */

/**
 * Who points to whom: a table, one line for each place where the id of something else is stored. It is the only thing to touch when a new
 * reference appears: merge, delete and check come from here, and if one day the data goes to a database, each line is a foreign key.
 *
 * Each line (`References.Link`) says what it points to (`target`), where it comes from (`collection`, a master, or `file`, files of whoever adds it) and by
 * which path inside it (`path`, with `*` for each element of a list). On deleting, a line blocks or cleans itself (`cleans`). An application adds its
 * suyas a `References.ORGANIZATIONS`.
 *
 * The memberships (`memberships`) are also in the table, for merging and checking, but not on deleting: what happens to what is inside an entry that is
 * deleted is said by the policy (`policy`, see `DeletionPolicy`) and done by `Deletion`. What remains here is what is named from outside them: matches, files.
 */
export class References {
  /** Those of this library */
  /** @type {References.Link[]} */
  static ORGANIZATIONS = [
    { target: 'persons', collection: 'memberships', path: '*.member', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
    { target: 'sites', collection: 'memberships', path: '*.member', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
    { target: 'teams', collection: 'memberships', path: '*.member', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
    { target: 'organizations', collection: 'memberships', path: '*.member', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
    { target: 'organizations', collection: 'memberships', path: '*.memberOf', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
    { target: 'teams', collection: 'memberships', path: '*.memberOf', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
    { target: 'persons', collection: 'memberships', path: '*.memberOf', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
    { target: 'sites', collection: 'memberships', path: '*.memberOf', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' }
  ];



  /** @type {References.Link[]} */
  links;

  /** What happens to what is inside what is deleted */
  /** @type {DeletionPolicy} */
  policy;

  /**
   * @param {References.Link[]} [links]
   * @param {{policy?: DeletionPolicy | DeletionPolicy.Data}} [options] The application's deletion policy; without it, the library's (`DeletionPolicy.DEFAULT`)
   */
  constructor(links = References.ORGANIZATIONS, { policy } = {}) {
    this.links = links;
    this.policy = DeletionPolicy.of(policy);
  }

  /**
   * @param {(link: References.Link) => boolean} [filter]
   * @returns {References.Link[]} Those looked at on deleting: all but the memberships, which belong to the policy
   */
  #external(filter = () => true) {
    return this.links.filter(l => l.collection !== 'memberships' && filter(l));
  }

  /**
   * @param {any} node
   * @param {string[]} path
   * @param {References.Spot[]} [spots]
   * @param {{list: any[], item: any} | undefined} [row] The element of a list being walked
   * @param {{owner: any, key: string} | undefined} [holder] Whoever holds the list being walked
   * @returns {References.Spot[]} Where each value of that path is
   */
  static #spots(node, path, spots = [], row, holder) {
    if (node === null || typeof node !== 'object') return spots;
    const [step, ...rest] = path;
    if (step === '*') {
      if (!Array.isArray(node)) return spots;
      for (let i = 0; i < node.length; i++) {
        if (rest.length) References.#spots(node[i], rest, spots, { list: node, item: node[i] }, holder);
        else spots.push({ container: node, key: i, holder });
      }
    } else if (rest.length) {
      References.#spots(node[step], rest, spots, row, { owner: node, key: step });
    } else if (node[step] !== undefined) {
      spots.push({ container: node, key: step, row });
    }
    return spots;
  }

  /**
   * @param {any} json
   * @param {References.Link} link
   * @returns {References.Spot[]} Where each id of that line is: in the rows it says (`rows`), if it says which
   */
  static #on(json, link) {
    const spots = References.#spots(json, Array.isArray(link.path) ? link.path : link.path.split('.'));
    const rows = link.rows;
    return rows ? spots.filter(s => s.row && rows(s.row.item)) : spots;
  }

  /**
   * @param {References.Spot} spot
   * @param {References.Link} link
   * @returns {string | undefined} The id stored there: the value, or, in a line with a `prefix`, what comes after it; nothing if the value is not one of those
   */
  static #idAt({ container, key }, link) {
    const value = container[key];
    if (link.prefix === undefined) return value;
    return typeof value === 'string' && value.startsWith(link.prefix) ? value.slice(link.prefix.length) : undefined;
  }

  /**
   * @param {string} id
   * @param {References.Link} link
   * @returns {string} What is stored for that id in that line
   */
  static #stored(id, link) {
    return link.prefix === undefined ? id : `${link.prefix}${id}`;
  }

  /**
   * @param {MasterEditor.Repo} repo
   * @param {References.Link} link
   * @returns {Promise<{name: string, json: any}[]>} What that line looks at
   */
  static async #sources(repo, link) {
    return Promise.all((await References.#names(repo, link)).map(async name => ({ name, json: link.collection ? await StoreQuery.all(repo.storeOf(name)) : await repo.read(name) })));
  }

  /**
   * @param {MasterEditor.Repo} repo
   * @param {References.Link} link
   * @returns {Promise<string[]>} Where that line looks: its master, or the files with its name
   */
  static async #names(repo, link) {
    if (link.collection) return [link.collection];
    return (await repo.names()).filter(name => /** @type {RegExp} */ (link.file).test(name));
  }

  /**
   * Changes what a line looks at in one of its places, reading and writing it in the same turn of the repository's queue.
   *
   * @param {MasterEditor.Repo} repo
   * @param {References.Link} link
   * @param {string} name
   * @param {(json: any) => boolean} change Changes what was read in its place and says whether anything changed: if not, it is not written
   */
  static async #edit(repo, link, name, change) {
    /** @param {any} json */
    const apply = json => (change(json) ? json : undefined);
    if (link.collection) await OrganizationsEntry.changeKind(repo.storeOf(link.collection), link.collection, apply);
    else await repo.updateFile(name, apply);
  }

  /**
   * @param {References.Spot} spot
   * @param {boolean} [wholeRow] Without that id the row means nothing: it goes whole
   */
  static #cut({ container, key, holder, row }, wholeRow = false) {
    if (wholeRow && row) { row.list.splice(row.list.indexOf(row.item), 1); return; }
    if (!Array.isArray(container)) { delete container[key]; return; }
    container.splice(/** @type {number} */ (key), 1);
    if (!container.length && holder) delete holder.owner[holder.key];
  }

  /**
   * Puts `keep` where there is `drop`. In a list it is not repeated; and if the id is unique among its rows (`unique`) and that of `keep` was already there, the two are joined
   * into one and that of `keep` rules. With a function, only among the rows it says are the same thing.
   *
   * @param {References.Spot} spot
   * @param {string} keep
   * @param {References.Link['unique']} [unique]
   */
  static #put({ container, key, row }, keep, unique = false) {
    if (Array.isArray(container)) {
      container[/** @type {number} */ (key)] = keep;
      container.splice(0, container.length, ...new Set(container));
      return;
    }
    const same = typeof unique === 'function' ? unique : () => true;
    const twin = unique ? row?.list.find(item => item !== row.item && item?.[key] === keep && same(row.item, item)) : undefined;
    if (!twin) { container[key] = keep; return; }
    Object.assign(twin, { ...row?.item, ...twin });
    row?.list.splice(row.list.indexOf(row.item), 1);
  }

  /**
   * @param {MasterEditor.Repo} repo
   * @param {string} target
   * @param {string} id
   * @param {Set<string>} [skip] Files that are not looked at: those that are going to be deleted with it
   * @returns {Promise<MasterEditor.Reference[]>} What prevents deleting it
   */
  async count(repo, target, id, skip = new Set()) {
    /** @type {Map<string, MasterEditor.Reference>} */
    const counts = new Map();
    for (const link of this.#external(l => l.target === target && !l.cleans)) {
      for (const { name, json } of await References.#sources(repo, link)) {
        if (skip.has(name)) continue;
        const hits = References.#on(json, link).filter(s => References.#idAt(s, link) === id).length;
        if (hits) References.#add(counts, link, hits);
      }
    }
    return [...counts.values()];
  }

  /**
   * @param {Map<string, MasterEditor.Reference>} counts
   * @param {References.Link} link
   * @param {number} hits
   */
  static #add(counts, link, hits) {
    const known = counts.get(link.one) ?? { count: 0, one: link.one, many: link.many };
    known.count += hits;
    counts.set(link.one, known);
  }

  /**
   * The files that go with what is deleted (`cleans: 'file'`).
   *
   * @param {MasterEditor.Repo} repo
   * @param {{kind: string, id: string}[]} items
   * @returns {Promise<{link: References.Link, name: string, of: {kind: string, id: string}}[]>}
   */
  async files(repo, items) {
    /** @type {{link: References.Link, name: string, of: {kind: string, id: string}}[]} */
    const files = [];
    for (const item of items) {
      for (const link of this.#external(l => l.target === item.kind && l.cleans === 'file')) {
        for (const { name, json } of await References.#sources(repo, link)) {
          if (References.#on(json, link).some(s => References.#idAt(s, link) === item.id)) files.push({ link, name, of: item });
        }
      }
    }
    return files;
  }

  /**
   * What named `dropId` now names `keepId`.
   *
   * @param {MasterEditor.Repo} repo
   * @param {string} target
   * @param {string} keepId
   * @param {string} dropId
   * @param {Record<string, any> & {files: string[]}} summary Says how much has changed, by the `summary` of each line
   */
  async rename(repo, target, keepId, dropId, summary) {
    const links = this.links.filter(l => l.target === target);
    for (const { summary: key } of links) if (key) summary[key] ??= 0;
    for (const link of links) {
      for (const name of await References.#names(repo, link)) {
        await References.#edit(repo, link, name, json => {
          const spots = References.#on(json, link).filter(s => References.#idAt(s, link) === dropId);
          if (!spots.length) return false;
          for (const spot of spots.reverse()) References.#put(spot, References.#stored(keepId, link), link.unique);
          if (link.summary) summary[link.summary] += spots.length;
          if (!summary.files.includes(name)) summary.files.push(name);
          return true;
        });
      }
    }
  }

  /**
   * Removes what cleans itself on deleting (`cleans`): what does not prevent deleting.
   *
   * @param {MasterEditor.Repo} repo
   * @param {string} target
   * @param {string} id
   * @param {Record<string, any> & {files: string[]}} summary
   */
  async clean(repo, target, id, summary) {
    for (const link of this.#external(l => l.target === target && l.cleans)) {
      if (link.cleans === 'file') {
        for (const { name, json } of await References.#sources(repo, link)) {
          if (!References.#on(json, link).some(s => References.#idAt(s, link) === id)) continue;
          if (!repo.remove) throw new Error(`No se puede borrar ${name}: el repositorio no borra ficheros`);
          await repo.remove(name);
          if (link.summary) summary[link.summary] = (summary[link.summary] ?? 0) + 1;
          summary.files.push(name);
        }
        continue;
      }
      for (const name of await References.#names(repo, link)) {
        await References.#edit(repo, link, name, json => {
          const spots = References.#on(json, link).filter(s => References.#idAt(s, link) === id);
          if (!spots.length) return false;
          for (const spot of spots.reverse()) References.#cut(spot, link.cleans === 'row');
          if (link.summary) summary[link.summary] = (summary[link.summary] ?? 0) + spots.length;
          summary.files.push(name);
          return true;
        });
      }
    }
  }

  /**
   * What points to something that does not exist. A kind without any entry is not looked at: it is not known what is in it.
   *
   * @param {MasterEditor.Repo} repo
   * @returns {Promise<References.Loose[]>}
   */
  async check(repo) {
    return (await this.#walk(repo)).map(({ link, id, name }) => ({ target: link.target, id, source: name, one: link.one }));
  }

  /**
   * Fixes what can be fixed: if a loose id is that of a provider of something that exists, it is translated; if not, it is removed if the line says it can be
   * (`loose: 'remove'`). The rest stays and is returned for someone to look at.
   *
   * @param {MasterEditor.Repo} repo
   * @returns {Promise<{fixed: number, left: References.Loose[]}>}
   */
  async repair(repo) {
    let fixed = 0;
    /** @type {References.Loose[]} */
    const left = [];
    const hits = await this.#walk(repo);
    const refs = await this.#byRef(repo, hits);
    /** @type {Map<string, {name: string, fixes: Map<References.Link, Map<string, string | undefined>>}>} By file, which loose id of each line is translated (to what) or removed */
    const plan = new Map();

    for (const { link, id, name } of hits) {
      const translated = refs.get(link.target)?.get(id);
      if (translated === undefined && link.loose !== 'remove') { left.push({ target: link.target, id, source: name, one: link.one }); continue; }
      const file = plan.get(`${link.collection ?? ''}|${name}`) ?? { name, fixes: new Map() };
      file.fixes.set(link, (file.fixes.get(link) ?? new Map()).set(id, translated));
      plan.set(`${link.collection ?? ''}|${name}`, file);
    }
    // What is fixed is looked up again inside the queue: what was read before may have changed
    for (const { name, fixes } of plan.values()) {
      await References.#edit(repo, [...fixes.keys()][0], name, json => {
        const before = fixed;
        for (const [link, byId] of fixes) {
          for (const spot of References.#on(json, link).filter(s => byId.has(String(References.#idAt(s, link)))).reverse()) {
            const translated = byId.get(String(References.#idAt(spot, link)));
            if (translated === undefined) References.#cut(spot); else References.#put(spot, References.#stored(translated, link), link.unique);
            fixed++;
          }
        }
        return fixed > before;
      });
    }
    return { fixed, left };
  }

  /**
   * @param {MasterEditor.Repo} repo
   * @param {{link: References.Link}[]} hits
   * @returns {Promise<Map<string, Map<string, string>>>} By kind, the own id of each provider id
   */
  async #byRef(repo, hits) {
    /** @type {Map<string, Map<string, string>>} */
    const refs = new Map();
    for (const target of new Set(hits.map(h => h.link.target))) {
      refs.set(target, new Map((await StoreQuery.all(repo.storeOf(target))).flatMap(entry =>
        (entry.sources ?? []).filter((/** @type {any} */ s) => s.ref !== undefined).map((/** @type {any} */ s) => [String(s.ref), entry.id]))));
    }
    return refs;
  }

  /**
   * @param {MasterEditor.Repo} repo
   * @returns {Promise<{link: References.Link, id: string, name: string, json: any, spot: References.Spot}[]>} Each value without a destination
   */
  async #walk(repo) {
    /** @type {Map<string, Set<string>>} */
    const known = new Map();
    const hits = [];
    /** @type {Map<string, any>} A same file is read once: several lines may fix it */
    const read = new Map();

    const links = this.links;
    for (const target of new Set(links.map(l => l.target))) known.set(target, await StoreQuery.ids(repo.storeOf(target)));
    // A membership points to an organization or a team: it is checked against both
    const targets = (/** @type {References.Link} */ link) => links.filter(l => String(l.path) === String(link.path) && l.collection === link.collection && String(l.file) === String(link.file)).map(l => l.target);

    for (const link of links) {
      if (!targets(link).some(t => known.get(t)?.size) || targets(link)[0] !== link.target) continue;
      for (const { name, json: fresh } of await References.#sources(repo, link)) {
        const key = `${link.collection ?? ''}|${name}`;
        if (!read.has(key)) read.set(key, fresh);
        const json = read.get(key);
        for (const spot of References.#on(json, link)) {
          const found = References.#idAt(spot, link);
          const id = found === undefined ? '' : String(found);
          if (id && !targets(link).some(t => known.get(t)?.has(id))) hits.push({ link, id, name, json, spot });
        }
      }
    }
    return hits;
  }
}

/**
 * @typedef {object} References.Link A place where the id of something else is stored
 * @property {string} target The kind it points to
 * @property {string} [collection] The master it comes from
 * @property {RegExp} [file] Or the files it comes from, if it is not a master
 * @property {string | string[]} path The path to the id: `*.memberOf`. As a list of steps, when a name has a dot in it (`['matches', '*', 'calendar.homeTeam', 'href']`)
 * @property {string} [prefix] What comes before the id in what is stored (`urn:pim:contacts:`, the reference of an event to an entry, `events` MODEL 2.7): the id is what comes after it,
 *   and a value that does not start with it is not an id of this line
 * @property {string} one How it is said if it is one («grupo»)
 * @property {string} many Y si son varios («grupos»)
 * @property {string} [summary] The count of what changes on merging
 * @property {boolean | 'row' | 'file'} [cleans] Does not prevent deleting: it removes itself; with `row`, the whole row goes, and with `file`, the whole file
 * @property {(row: any) => boolean} [rows] Only the rows that meet this: of a list of fields (`additionalProperty`), those of one type
 * @property {boolean | ((row: any, other: any) => boolean)} [unique] The id appears once among its rows: if on merging two equal ones remain, they are joined. A
 *   function says which rows are the same thing: only those are joined
 * @property {'remove'} [loose] If it points to something that does not exist, it can be removed
 */

/**
 * @typedef {object} References.Spot Where an id is
 * @property {any} container
 * @property {string | number} key
 * @property {{list: any[], item: any}} [row] The row of a list it is in
 * @property {{owner: any, key: string}} [holder] Whoever holds the list it is in
 */

/**
 * @typedef {object} References.Loose Something that points to what does not exist
 * @property {string} target
 * @property {string} id
 * @property {string} source
 * @property {string} one
 */
