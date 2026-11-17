// @ts-check

import { OrganizationsEntry } from './OrganizationsEntry.js';
import { DeletionPolicy } from './DeletionPolicy.js';
import { StoreQuery } from './StoreQuery.js';
/** @import { MasterEditor } from './MasterEditor.js' */

/**
 * Quien apunta a quien: una tabla, una linea por cada sitio donde se guarda el id de otra cosa. Es lo unico que hay que tocar cuando aparece una
 * referencia nueva: fundir, borrar y comprobar salen de aqui, y si un dia los datos van a una base de datos, cada linea es una clave foranea.
 *
 * Cada linea (`References.Link`) dice a que apunta (`target`), de donde sale (`collection`, un maestro, o `file`, ficheros de quien la anade) y por
 * que camino dentro de el (`path`, con `*` para cada elemento de una lista). Al borrar, una linea bloquea o se limpia sola (`cleans`). Una aplicacion suma las
 * suyas a `References.ORGANIZATIONS`.
 *
 * Las pertenencias (`memberships`) tambien estan en la tabla, para fundir y comprobar, pero no al borrar: lo que pasa con lo que hay dentro de una entrada que se
 * borra lo dice la politica (`policy`, ver `DeletionPolicy`) y lo hace `Deletion`. Aqui queda lo que se nombra desde fuera de ellas: partidos, ficheros.
 */
export class References {
  /** Las de esta libreria */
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

  /** Que pasa con lo que hay dentro de lo que se borra */
  /** @type {DeletionPolicy} */
  policy;

  /**
   * @param {References.Link[]} [links]
   * @param {{policy?: DeletionPolicy | DeletionPolicy.Data}} [options] La politica de borrado de la aplicacion; sin ella, la de la libreria (`DeletionPolicy.DEFAULT`)
   */
  constructor(links = References.ORGANIZATIONS, { policy } = {}) {
    this.links = links;
    this.policy = DeletionPolicy.of(policy);
  }

  /**
   * @param {(link: References.Link) => boolean} [filter]
   * @returns {References.Link[]} Las que se miran al borrar: todas menos las pertenencias, que son de la politica
   */
  #external(filter = () => true) {
    return this.links.filter(l => l.collection !== 'memberships' && filter(l));
  }

  /**
   * @param {any} node
   * @param {string[]} path
   * @param {References.Spot[]} [spots]
   * @param {{list: any[], item: any} | undefined} [row] El elemento de una lista por el que se va
   * @param {{owner: any, key: string} | undefined} [holder] Quien tiene la lista por la que se va
   * @returns {References.Spot[]} Donde esta cada valor de ese camino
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
   * @returns {References.Spot[]} Donde esta cada id de esa linea: en las filas que ella dice (`rows`), si dice cuales
   */
  static #on(json, link) {
    const spots = References.#spots(json, link.path.split('.'));
    const rows = link.rows;
    return rows ? spots.filter(s => s.row && rows(s.row.item)) : spots;
  }

  /**
   * @param {MasterEditor.Repo} repo
   * @param {References.Link} link
   * @returns {Promise<{name: string, json: any}[]>} Lo que esa linea mira
   */
  static async #sources(repo, link) {
    return Promise.all((await References.#names(repo, link)).map(async name => ({ name, json: link.collection ? await StoreQuery.all(repo.storeOf(name)) : await repo.read(name) })));
  }

  /**
   * @param {MasterEditor.Repo} repo
   * @param {References.Link} link
   * @returns {Promise<string[]>} Donde mira esa linea: su maestro, o los ficheros que hay con su nombre
   */
  static async #names(repo, link) {
    if (link.collection) return [link.collection];
    return (await repo.names()).filter(name => /** @type {RegExp} */ (link.file).test(name));
  }

  /**
   * Cambia lo que mira una linea en uno de sus sitios, leyendolo y escribiendolo en la misma vuelta de la cola del repositorio.
   *
   * @param {MasterEditor.Repo} repo
   * @param {References.Link} link
   * @param {string} name
   * @param {(json: any) => boolean} change Cambia lo leido en su sitio y dice si ha cambiado algo: si no, no se escribe
   */
  static async #edit(repo, link, name, change) {
    /** @param {any} json */
    const apply = json => (change(json) ? json : undefined);
    if (link.collection) await OrganizationsEntry.changeKind(repo.storeOf(link.collection), link.collection, apply);
    else await repo.updateFile(name, apply);
  }

  /**
   * @param {References.Spot} spot
   * @param {boolean} [wholeRow] Sin ese id la fila no significa nada: se va entera
   */
  static #cut({ container, key, holder, row }, wholeRow = false) {
    if (wholeRow && row) { row.list.splice(row.list.indexOf(row.item), 1); return; }
    if (!Array.isArray(container)) { delete container[key]; return; }
    container.splice(/** @type {number} */ (key), 1);
    if (!container.length && holder) delete holder.owner[holder.key];
  }

  /**
   * Pone `keep` donde hay `drop`. En una lista no se repite; y si el id es unico en sus filas (`unique`) y la de `keep` ya estaba, las dos se juntan
   * en una y manda la suya. Con una funcion, solo entre las filas que ella dice que son la misma cosa.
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
   * @param {Set<string>} [skip] Ficheros que no se miran: los que se van a borrar con el
   * @returns {Promise<MasterEditor.Reference[]>} Lo que impide borrarlo
   */
  async count(repo, target, id, skip = new Set()) {
    /** @type {Map<string, MasterEditor.Reference>} */
    const counts = new Map();
    for (const link of this.#external(l => l.target === target && !l.cleans)) {
      for (const { name, json } of await References.#sources(repo, link)) {
        if (skip.has(name)) continue;
        const hits = References.#on(json, link).filter(s => s.container[s.key] === id).length;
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
   * Los ficheros que se van con lo que se borra (`cleans: 'file'`).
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
          if (References.#on(json, link).some(s => s.container[s.key] === item.id)) files.push({ link, name, of: item });
        }
      }
    }
    return files;
  }

  /**
   * Lo que nombraba a `dropId` pasa a nombrar a `keepId`.
   *
   * @param {MasterEditor.Repo} repo
   * @param {string} target
   * @param {string} keepId
   * @param {string} dropId
   * @param {Record<string, any> & {files: string[]}} summary Dice cuanto ha cambiado, por el `summary` de cada linea
   */
  async rename(repo, target, keepId, dropId, summary) {
    const links = this.links.filter(l => l.target === target);
    for (const { summary: key } of links) if (key) summary[key] ??= 0;
    for (const link of links) {
      for (const name of await References.#names(repo, link)) {
        await References.#edit(repo, link, name, json => {
          const spots = References.#on(json, link).filter(s => s.container[s.key] === dropId);
          if (!spots.length) return false;
          for (const spot of spots.reverse()) References.#put(spot, keepId, link.unique);
          if (link.summary) summary[link.summary] += spots.length;
          if (!summary.files.includes(name)) summary.files.push(name);
          return true;
        });
      }
    }
  }

  /**
   * Quita lo que se limpia solo al borrar (`cleans`): lo que no impide borrar.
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
          if (!References.#on(json, link).some(s => s.container[s.key] === id)) continue;
          if (!repo.remove) throw new Error(`No se puede borrar ${name}: el repositorio no borra ficheros`);
          await repo.remove(name);
          if (link.summary) summary[link.summary] = (summary[link.summary] ?? 0) + 1;
          summary.files.push(name);
        }
        continue;
      }
      for (const name of await References.#names(repo, link)) {
        await References.#edit(repo, link, name, json => {
          const spots = References.#on(json, link).filter(s => s.container[s.key] === id);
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
   * Lo que apunta a algo que no existe. Una clase sin ninguna entrada no se mira: no se sabe que hay en ella.
   *
   * @param {MasterEditor.Repo} repo
   * @returns {Promise<References.Loose[]>}
   */
  async check(repo) {
    return (await this.#walk(repo)).map(({ link, id, name }) => ({ target: link.target, id, source: name, one: link.one }));
  }

  /**
   * Arregla lo que se puede: si un id suelto es el de un proveedor de algo que existe, se traduce; si no, se quita si la linea dice que se puede
   * (`loose: 'remove'`). Lo demas se queda y se devuelve para que lo mire alguien.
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
    /** @type {Map<string, {name: string, fixes: Map<References.Link, Map<string, string | undefined>>}>} Por fichero, que id suelto de cada linea se traduce (a que) o se quita */
    const plan = new Map();

    for (const { link, id, name } of hits) {
      const translated = refs.get(link.target)?.get(id);
      if (translated === undefined && link.loose !== 'remove') { left.push({ target: link.target, id, source: name, one: link.one }); continue; }
      const file = plan.get(`${link.collection ?? ''}|${name}`) ?? { name, fixes: new Map() };
      file.fixes.set(link, (file.fixes.get(link) ?? new Map()).set(id, translated));
      plan.set(`${link.collection ?? ''}|${name}`, file);
    }
    // Lo que se arregla se busca otra vez dentro de la cola: lo leido antes puede haber cambiado
    for (const { name, fixes } of plan.values()) {
      await References.#edit(repo, [...fixes.keys()][0], name, json => {
        const before = fixed;
        for (const [link, byId] of fixes) {
          for (const spot of References.#on(json, link).filter(s => byId.has(String(s.container[s.key]))).reverse()) {
            const translated = byId.get(String(spot.container[spot.key]));
            if (translated === undefined) References.#cut(spot); else References.#put(spot, translated, link.unique);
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
   * @returns {Promise<Map<string, Map<string, string>>>} Por clase, el id propio de cada id de proveedor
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
   * @returns {Promise<{link: References.Link, id: string, name: string, json: any, spot: References.Spot}[]>} Cada valor sin destino
   */
  async #walk(repo) {
    /** @type {Map<string, Set<string>>} */
    const known = new Map();
    const hits = [];
    /** @type {Map<string, any>} Un mismo fichero se lee una vez: varias lineas pueden arreglarlo */
    const read = new Map();

    const links = this.links;
    for (const target of new Set(links.map(l => l.target))) known.set(target, await StoreQuery.ids(repo.storeOf(target)));
    // Una pertenencia apunta a una organizacion o a un equipo: se mira contra las dos
    const targets = (/** @type {References.Link} */ link) => links.filter(l => l.path === link.path && l.collection === link.collection && String(l.file) === String(link.file)).map(l => l.target);

    for (const link of links) {
      if (!targets(link).some(t => known.get(t)?.size) || targets(link)[0] !== link.target) continue;
      for (const { name, json: fresh } of await References.#sources(repo, link)) {
        const key = `${link.collection ?? ''}|${name}`;
        if (!read.has(key)) read.set(key, fresh);
        const json = read.get(key);
        for (const spot of References.#on(json, link)) {
          const id = String(spot.container[spot.key]);
          if (id && !targets(link).some(t => known.get(t)?.has(id))) hits.push({ link, id, name, json, spot });
        }
      }
    }
    return hits;
  }
}

/**
 * @typedef {object} References.Link Un sitio donde se guarda el id de otra cosa
 * @property {string} target La clase a la que apunta
 * @property {string} [collection] El maestro de donde sale
 * @property {RegExp} [file] O los ficheros de donde sale, si no es un maestro
 * @property {string} path El camino hasta el id: `*.memberOf`
 * @property {string} one Como se dice si es uno («grupo»)
 * @property {string} many Y si son varios («grupos»)
 * @property {string} [summary] La cuenta de lo que cambia al fundir
 * @property {boolean | 'row' | 'file'} [cleans] No impide borrar: se quita sola; con `row`, se va la fila entera, y con `file`, el fichero entero
 * @property {(row: any) => boolean} [rows] Solo las filas que cumplan esto: de una lista de campos (`additionalProperty`), los de un tipo
 * @property {boolean | ((row: any, other: any) => boolean)} [unique] El id sale una vez entre sus filas: si al fundir quedan dos iguales, se juntan. Una
 *   funcion dice que filas son la misma cosa: solo esas se juntan
 * @property {'remove'} [loose] Si apunta a algo que no existe, se puede quitar
 */

/**
 * @typedef {object} References.Spot Donde esta un id
 * @property {any} container
 * @property {string | number} key
 * @property {{list: any[], item: any}} [row] La fila de una lista en la que esta
 * @property {{owner: any, key: string}} [holder] Quien tiene la lista en la que esta
 */

/**
 * @typedef {object} References.Loose Algo que apunta a lo que no existe
 * @property {string} target
 * @property {string} id
 * @property {string} source
 * @property {string} one
 */
