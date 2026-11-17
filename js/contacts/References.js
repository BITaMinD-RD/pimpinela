// @ts-check

import { OrganizationsEntry } from './OrganizationsEntry.js';
import { StoreQuery } from './StoreQuery.js';
/** @import { MasterEditor } from './MasterEditor.js' */

/**
 * Quien apunta a quien: una tabla, una linea por cada sitio donde se guarda el id de otra cosa. Es lo unico que hay que tocar cuando aparece una
 * referencia nueva: fundir, borrar y comprobar salen de aqui, y si un dia los datos van a una base de datos, cada linea es una clave foranea.
 *
 * Cada linea (`References.Link`) dice a que apunta (`target`), de donde sale (`collection`, un maestro, o `file`, ficheros de quien la anade) y por
 * que camino dentro de el (`path`, con `*` para cada elemento de una lista). Al borrar, una linea bloquea, se limpia sola (`cleans`) o se lleva lo
 * que nombra (`takes`). Una aplicacion suma las suyas a `References.ORGANIZATIONS`.
 */
export class References {
  /** Las de esta libreria */
  /** @type {References.Link[]} */
  static ORGANIZATIONS = [
    { target: 'persons', collection: 'memberships', path: '*.member', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
    { target: 'organizations', collection: 'memberships', path: '*.memberOf', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
    // A site placed in a team goes with the team; what else is in it (people, teams) blocks it
    { target: 'teams', collection: 'memberships', path: '*.memberOf', one: 'pertenencia', many: 'pertenencias', summary: 'memberships', where: { field: 'member', kind: 'sites', not: true } },
    { target: 'teams', collection: 'memberships', path: '*.memberOf', one: 'pertenencia', many: 'pertenencias', summary: 'memberships', cleans: 'row', where: { field: 'member', kind: 'sites' } },
    { target: 'sites', collection: 'memberships', path: '*.member', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' }
  ];

  /**
   * Que clases son permanentes sin chincheta: un borrado en cascada no se las lleva aunque se queden sin nada. Lo de esta libreria; una aplicacion
   * da su tabla (`permanent`)
   * @type {Record<string, boolean>}
   */
  static PERMANENT = { organizations: true };

  /** @type {References.Link[]} */
  links;

  /** @type {Record<string, boolean>} */
  permanent;

  /**
   * @param {References.Link[]} [links]
   * @param {{permanent?: Record<string, boolean>}} [options] Que clases son permanentes sin chincheta
   */
  constructor(links = References.ORGANIZATIONS, { permanent = References.PERMANENT } = {}) {
    this.links = links;
    this.permanent = permanent;
  }

  /**
   * @param {Record<string, any>} entry
   * @param {string} kind Su clase
   * @returns {boolean} Si un borrado en cascada no se la lleva: su chincheta o, sin ella, su clase
   */
  isPermanent(entry, kind) {
    return OrganizationsEntry.pinOf(entry) ?? this.permanent[kind] ?? false;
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
   * @param {References.Link[]} links
   * @returns {Promise<References.Link[]>} Las mismas, y las que distinguen por la clase de lo que apunta otro campo de la fila (`where`) con `rows` que mira esa
   *   clase en el almacen de ahora: lo que no se conoce no es de ninguna clase
   */
  static async #resolve(repo, links) {
    return Promise.all(links.map(async link => {
      if (!link.where) return link;
      const { field, kind, not = false } = link.where;
      const ids = await StoreQuery.ids(repo.storeOf(kind));
      const own = link.rows;
      return { ...link, rows: (/** @type {any} */ row) => (own?.(row) ?? true) && ids.has(row?.[field]) !== not };
    }));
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
    for (const link of await References.#resolve(repo, this.links.filter(l => l.target === target && !l.cleans && !l.takes))) {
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
   * @param {any[]} json
   * @param {References.Link} link
   * @param {(id: any) => boolean} gone Si lo que nombra la linea se va
   * @returns {Map<string, boolean>} Lo que nombran por `via` las filas de lo que se va, y si cuelga tambien de algo que se queda
   */
  static #children(json, link, gone) {
    const key = /** @type {string} */ (link.path.split('.').at(-1));
    const rows = References.#on(json, link).map(s => s.row?.item ?? s.container);
    /** @type {Map<string, boolean>} */
    const children = new Map();
    for (const row of rows.filter(r => gone(r[key]))) children.set(row[/** @type {string} */ (link.via)], false);
    for (const row of rows.filter(r => r[key] !== undefined && !gone(r[key]))) {
      if (children.has(row[/** @type {string} */ (link.via)])) children.set(row[/** @type {string} */ (link.via)], true);
    }
    return children;
  }

  /**
   * Lo que se lleva consigo al borrarlo (`takes`): las entradas que cuelgan solo de el, y lo que cuelga de ellas. Una que cuelga tambien de otro,
   * o que es permanente (`isPermanent`), no se va: solo se suelta de este.
   *
   * @param {MasterEditor.Repo} repo
   * @param {string} target
   * @param {string} id
   * @returns {Promise<{kind: string, id: string}[]>} Primero las de mas abajo, en el orden en que se borran
   */
  async taken(repo, target, id) {
    /** @type {{kind: string, id: string}[]} */
    const found = [];
    for (const link of await References.#resolve(repo, this.links.filter(l => l.target === target && l.takes && !l.orphans))) {
      const children = repo.storeOf(/** @type {string} */ (link.takes));
      for (const { json } of await References.#sources(repo, link)) {
        for (const [child, elsewhere] of References.#children(json, link, value => value === id)) {
          // Permanente (su chincheta, o su clase), se queda: solo se suelta
          const permanent = this.isPermanent(await StoreQuery.one(children, child) ?? {}, /** @type {string} */ (link.takes));
          if (!elsewhere && !permanent) found.push(...await this.taken(repo, /** @type {string} */ (link.takes), child), { kind: /** @type {string} */ (link.takes), id: child });
        }
      }
    }
    return found;
  }

  /**
   * Todo lo que se va al borrar una entrada: lo que se lleva (`taken`), los ficheros que se van con ella y con eso (`cleans: 'file'`), y lo que se
   * queda sin nada (`orphans`): lo que solo estaba en lo que se va, sin nada mas que lo enlace fuera de esos ficheros, sin ser permanente y sin
   * que lo guarde `keep`.
   *
   * @param {MasterEditor.Repo} repo
   * @param {string} target
   * @param {string} id
   * @returns {Promise<{taken: {kind: string, id: string}[], files: {link: References.Link, name: string}[], orphans: {kind: string, id: string, link: References.Link}[]}>}
   */
  async plan(repo, target, id) {
    const taken = await this.taken(repo, target, id);
    const gone = [...taken, { kind: target, id }];
    const goneIds = new Set(gone.map(g => g.id));

    /** @type {{link: References.Link, name: string}[]} */
    const files = [];
    for (const { kind, id: each } of gone) {
      for (const link of await References.#resolve(repo, this.links.filter(l => l.target === kind && l.cleans === 'file'))) {
        for (const { name, json } of await References.#sources(repo, link)) {
          if (References.#on(json, link).some(s => s.container[s.key] === each)) files.push({ link, name });
        }
      }
    }
    const skip = new Set(files.map(f => f.name));

    /** @type {{kind: string, id: string, link: References.Link}[]} */
    const orphans = [];
    for (const kind of new Set(gone.map(g => g.kind))) {
      for (const link of await References.#resolve(repo, this.links.filter(l => l.target === kind && l.takes && l.orphans))) {
        const childKind = /** @type {string} */ (link.takes);
        const children = repo.storeOf(childKind);
        for (const { json } of await References.#sources(repo, link)) {
          for (const [child, elsewhere] of References.#children(json, link, value => goneIds.has(value))) {
            if (elsewhere || orphans.some(o => o.id === child)) continue;
            const entry = await StoreQuery.one(children, child);
            if (!entry || this.isPermanent(entry, childKind) || link.keep?.(entry)) continue;
            if ((await this.count(repo, childKind, child, skip)).length) continue;
            orphans.push({ kind: childKind, id: child, link });
          }
        }
      }
    }
    return { taken, files, orphans };
  }

  /**
   * Lo que se va con el al borrarlo, para decirlo antes: lo de `plan`, contado.
   *
   * @param {MasterEditor.Repo} repo
   * @param {string} target
   * @param {string} id
   * @returns {Promise<MasterEditor.Reference[]>}
   */
  async carried(repo, target, id) {
    /** @type {Map<string, MasterEditor.Reference>} */
    const counts = new Map();
    const { taken, files, orphans } = await this.plan(repo, target, id);
    for (const child of taken) References.#add(counts, /** @type {References.Link} */ (this.links.find(l => l.takes === child.kind && !l.orphans)), 1);
    for (const { link } of files) References.#add(counts, link, 1);
    for (const { link } of orphans) References.#add(counts, link, 1);
    return [...counts.values()];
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
    const links = await References.#resolve(repo, this.links.filter(l => l.target === target));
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
    // Lo que se lleva ya se ha borrado; lo que queda (lo que cuelga tambien de otro) solo se suelta
    for (const link of await References.#resolve(repo, this.links.filter(l => l.target === target && (l.cleans || l.takes)))) {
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
          for (const spot of spots.reverse()) References.#cut(spot, link.cleans === 'row' || Boolean(link.takes));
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

    const links = await References.#resolve(repo, this.links);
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
 * @property {string} [takes] No impide borrar: lo que nombra la fila por `via`, de esa clase, se borra con el (lo que cuelga de una clase de quien use la libreria), salvo
 *   que cuelgue tambien de otro
 * @property {string} [via] Con `takes`, el campo de la fila que nombra lo que se lleva: `member`
 * @property {(row: any) => boolean} [rows] Solo las filas que cumplan esto: de una lista de campos (`additionalProperty`), los de un tipo
 * @property {{field: string, kind: string, not?: boolean}} [where] Solo las filas cuyo campo `field` apunta a algo de esa clase (`sites`); con `not`, las que no.
 *   Para que una misma fila, segun a quien apunte, bloquee o se vaya con lo borrado: se declaran dos lineas, una con `not` y otra con `cleans`
 * @property {boolean} [orphans] Con `takes`, se lleva solo lo que se queda sin nada: lo que no esta en otro, ni lo enlaza nada fuera de lo que se borra
 * @property {(entry: any) => boolean} [keep] Con `orphans`, lo que se queda aunque se quede sin nada (a quien sigues)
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
