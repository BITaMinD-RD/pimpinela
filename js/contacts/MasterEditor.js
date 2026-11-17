// @ts-check

import { Sources } from './Sources.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';
import { Deletion } from './Deletion.js';
import { References } from './References.js';
import { StoreQuery } from './StoreQuery.js';
import { StoreWrite } from './StoreWrite.js';
import { StoreError } from './StoreError.js';

/**
 * Escribe en un maestro validando lo que entra: corregir lo tuyo, dar de alta una entrada que no viene de ningun
 * proveedor, añadir fuentes a `sources` sin quitar las que ya hay, fundir duplicados y borrar lo que nada enlaza. Es la base de los demas
 * editores, que ponen sus campos y lo que cuelga de cada uno. No pinta nada: la pantalla es `MasterEditorView`.
 *
 * Trabaja sobre el json tal cual, sin pasar por la clase, para no perder nada que no conozca. El repositorio es el de siempre:
 * `getMaster(clase)` y `write(nombre, datos)`.
 */
export class MasterEditor {
  /** Los textos libres de todas las entradas */
  static TEXTS = /** @type {const} */ (['name', 'notes']);

  /** @type {MasterEditor.Stores} */
  repo;

  /** @type {string} */
  kind;

  /** @type {string[]} */
  texts;

  /** Los textos sin los que una entrada no vale: vaciarlos es un error */
  /** @type {string[]} */
  required;

  /** Si una entrada nueva lleva `survey` como fuente (la de un organizador no tiene `sources`) */
  /** @type {boolean} */
  sources;

  /** Quien apunta a quien: de aqui salen fundir y borrar. Una aplicacion le da la tabla con lo suyo */
  /** @type {References} */
  links = new References();

  /** @type {() => string} */
  #newId;

  /**
   * @param {MasterEditor.Stores} repo
   * @param {string} kind La clase del maestro, como la pide `getMaster`: `organizations`, `teams`
   * @param {{texts?: string[], required?: string[], newId?: () => string, sources?: boolean}} [options] Los textos que admite, los obligatorios, como se inventa un id y si guarda fuentes
   */
  constructor(repo, kind, { texts = [...MasterEditor.TEXTS], required = [], newId = MasterEditor.randomId, sources = true } = {}) {
    this.sources = sources;
    this.repo = repo;
    this.kind = kind;
    this.texts = texts;
    this.required = required;
    this.#newId = newId;
  }

  /** @returns {string} Ocho caracteres al azar (como `Identities.randomId`, que esta fuera de esta libreria) */
  static randomId() {
    return [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /** @returns {Promise<any[]>} Las entradas, por nombre */
  async list() {
    const entries = await StoreQuery.all(this.repo.storeOf(this.kind));
    return entries.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'es'));
  }

  /**
   * Cambia lo que se pasa de una entrada. Un valor vacio lo quita; lo que no viene, no se toca.
   *
   * @param {string} id
   * @param {MasterEditor.Values} values
   * @returns {Promise<any>} La entrada ya guardada
   */
  async save(id, values) {
    const store = this.repo.storeOf(this.kind);
    // Si otro cambia la lista entre leer y escribir (`stateMismatch`), se vuelve a leer: dos `save` seguidos no se pisan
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
   * Da de alta una entrada a mano: id propio, con `survey` como unica fuente.
   *
   * @param {MasterEditor.Values} values
   * @returns {Promise<any>}
   */
  async create(values) {
    const entry = { id: '' };
    await this.apply(entry, values, { creating: true });
    // El origen de una entrada a mano eres tu: lo que apuntas queda como fuente `survey`, y lo de arriba se puede cambiar sin perderlo
    if (this.sources) entry.sources = [this.surveyOf(entry), ...(entry.sources ?? [])];

    // Una clase de entradas es una parte de la coleccion: lo nuevo toma su rol, como al escribirla entera (`withKind`)
    const stored = OrganizationsEntry.rolesOf(this.kind) ? OrganizationsEntry.withKind([], this.kind, [entry])[0] : entry;
    // Un id que ya esta no entra (`invalidProperties` en `id`): se prueba con otro
    const store = this.repo.storeOf(this.kind);
    for (let attempt = 0; attempt < StoreWrite.TRIES * 20; attempt++) {
      entry.id = stored.id = this.#newId();
      const { created, notCreated } = await store.set({ create: { new: stored } });
      // El almacen puede dar otro id que el pedido (el de su motor): vale el que vuelve
      if (created?.new) { entry.id = created.new.id; return entry; }
      if (!notCreated.new.properties?.includes('id')) StoreWrite.check({ notCreated });
    }
    throw new Error('No se ha podido inventar un id libre');
  }

  /**
   * @param {Record<string, any>} entry
   * @returns {Sources.Source} La fuente de lo apuntado a mano
   */
  surveyOf(entry) {
    return Sources.clean({ provider: Sources.SURVEY, name: entry.name });
  }

  /**
   * Funde un duplicado en otra entrada: el que se va deja en el que se queda sus fuentes y lo que el otro no tenga, y todo lo que lo
   * nombraba pasa a nombrar al que se queda (`links`). Lo del que se queda manda siempre.
   *
   * @param {string} keepId El que se queda
   * @param {string} dropId El que se va
   * @returns {Promise<Record<string, any> & {files: string[]}>} Lo que se cambio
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
   * Lo que impide borrar una entrada desde fuera de las pertenencias (`links`): partidos, ficheros. Una aplicacion suma lo suyo aqui.
   *
   * @param {string} id
   * @returns {Promise<MasterEditor.Reference[]>}
   */
  ownBlockers(id) {
    return this.links.count(this.repo, this.kind, id);
  }

  /**
   * Todo lo que hace falta para confirmar un borrado, segun la politica (`links.policy`): lo que se va, lo que se suelta, lo que lo impide (`blocked`) y lo que
   * espera una decision (`pending`). No cambia nada.
   *
   * @param {string} id
   * @param {Record<string, boolean>} [decisions] Por id, lo decidido de lo que se pregunta (`Deletion.plan`)
   * @returns {Promise<Deletion.Plan>}
   */
  async plan(id, decisions = {}) {
    const plan = await new Deletion(this.repo, this.links).plan(this.kind, id, decisions);
    plan.blocked.unshift(...await this.ownBlockers(id));
    return plan;
  }

  /**
   * @param {string} id
   * @returns {Promise<MasterEditor.Reference[]>} Lo que impide borrarla; vacio, se puede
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
   * Borra una entrada con lo que su politica manda (`DeletionPolicy`). Si algo lo impide no se toca nada y el error dice que (y que se puede fundir con otra).
   *
   * @param {string} id
   * @param {Record<string, boolean>} [decisions] Por id, lo decidido de lo que se pregunta: `false` lo deja y `true` lo borra; lo que se pregunta y no se decide, se queda
   * @returns {Promise<Record<string, any> & {files: string[]}>} Lo que se cambio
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
   * @returns {boolean} Si tiene la chincheta puesta
   */
  isPinned(entry) {
    return OrganizationsEntry.isPinned(entry);
  }

  /**
   * Lo que se va con una entrada al borrarla, para decirlo antes de borrar: lo de dentro, por clase, y sus ficheros.
   *
   * @param {string} id
   * @returns {Promise<MasterEditor.Reference[]>} Vacio, solo se va ella
   */
  async carried(id) {
    return new Deletion(this.repo, this.links).carried(await this.plan(id));
  }

  /**
   * Cambia un maestro y lo apunta entre los cambiados.
   *
   * @param {{files: string[]}} summary
   * @param {string} kind
   * @param {(entries: any[]) => any[]} change La lista de ahora, y la que queda
   */
  async put(summary, kind, change) {
    await OrganizationsEntry.changeKind(this.repo.storeOf(kind), kind, change);
    summary.files.push(kind);
  }

  /**
   * Lo que cada clase cambia ademas de los textos y las fuentes. Se llama con la entrada ya limpia de `sources`.
   *
   * @param {Record<string, any>} entry Se cambia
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

    // La lista de fuentes entera, como la deja quien edita: se quitan las que faltan y las que quedan conservan todo lo que traian. Sin ninguna, no
    // queda `sources`
    if ('sources' in values) {
      const kept = (values.sources ?? []).map(source => {
        if (!/^[a-z][a-z0-9_-]*$/.test(String(source.provider))) throw new Error(`"${source.provider}" no es un proveedor`);
        return Sources.clean({ ...source, ref: source.ref === '' ? undefined : source.ref, name: source.name === '' ? undefined : source.name });
      });
      if (kept.length) entry.sources = kept; else delete entry.sources;
    }

    // Lo que dice de esta entrada otro proveedor, encontrado a mano. Se suma a las fuentes o completa la que ya tenia ese id; las de
    // antes no se tocan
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

    // La chincheta, solo a mano: puesta, o quitada con false o null
    if ('pinned' in values) OrganizationsEntry.setValues(entry, OrganizationsEntry.PINNED, values.pinned ? [true] : []);

    await this.applyOwn(entry, values, options);
  }

  /**
   * @param {Record<string, any>} entry
   * @param {MasterEditor.Values} values Telefonos, correos y webs (`OrganizationsEntry.LISTS`): una lista vacia los quita
   */
  applyLists(entry, values) {
    for (const key of OrganizationsEntry.LISTS) {
      if (!(key in values)) continue;
      // Lo de una aplicacion no sale en el formulario: se queda como estaba
      const kept = key === 'additionalProperty' ? (entry[key] ?? []).filter(OrganizationsEntry.isExtension) : [];
      const list = [...OrganizationsEntry.valueList(values[key]), ...kept];
      if (list.length) entry[key] = list; else delete entry[key];
    }
  }

  /**
   * @param {Record<string, any>} entry
   * @param {MasterEditor.Values} values `color`: el principal (`OrganizationsEntry.setColor`); vacio, se quitan y vuelve a heredar los de arriba
   */
  applyColor(entry, values) {
    if ('color' in values) OrganizationsEntry.setColor(entry, values.color);
  }

  /**
   * @param {Record<string, any>} entry
   * @param {MasterEditor.Values} values `address`, con sus partes (`OrganizationsEntry.ADDRESS`): lo que venga vacio se quita
   */
  applyAddress(entry, values) {
    if (!('address' in values)) return;
    const address = Sources.clean(/** @type {any} */ (Object.fromEntries(OrganizationsEntry.ADDRESS.map(key => [key, String(values.address?.[key] ?? '').trim() || undefined]))));
    if (Object.keys(address).length) entry.address = address; else delete entry.address;
  }
}

/**
 * @typedef {object} MasterEditor.Reference Lo que enlaza a una entrada y bloquea su borrado
 * @property {string} [reason] Si lo da la politica, por que bloquea (`Deletion.Blocked`); lo de fuera de las pertenencias no lo dice
 * @property {number} count
 * @property {string} one Como se dice si es uno («equipo»)
 * @property {string} many Y si son varios («equipos»)
 */

/**
 * @typedef {object} MasterEditor.Values Lo que se puede cambiar de una entrada; cada clase admite ademas lo suyo
 * @property {string} [name]
 * @property {string} [notes]
 * @property {string} [color] El principal, `#rrggbb`; vacio quita los suyos (`OrganizationsEntry.setColor`)
 * @property {Sources.Source[]} [sources] Las fuentes enteras, como las deja quien edita: las que no vienen se quitan
 * @property {Record<string, string>} [refs] El id de la entrada en un proveedor, encontrado a mano, como `{osm: 'way/123'}`
 * @property {Sources.Source} [source] Lo que ese proveedor dice (`{provider, ref, name...}`)
 * @property {any} [parentOrganization]
 * @property {any} [familyName]
 * @property {boolean | null} [pinned] La chincheta, solo a mano: puesta, o quitada con false o null (`DeletionPolicy`)
 */

/**
 * @typedef {object} MasterEditor.Stores Lo que piden los editores de entradas y de pertenencias: almacenes, sin saber donde estan (un fichero, la red)
 * @property {(kind: string) => any} storeOf Ese maestro, o una clase de entradas, como algo a lo que se pregunta (`get`, `query`, `set`, `changes`: `ListStore`)
 * @property {EventTarget} [changes] Si avisa (`change`) cuando algo cambia, las listas se repintan
 */

/**
 * @typedef {object} MasterEditor.Repo Un `MasterEditor.Stores` que ademas lee y escribe los maestros enteros (de ahi sale `MasterStore`) y los ficheros sueltos
 * @property {(kind: string) => Promise<any[]>} getMaster
 * @property {(kind: string) => any} storeOf Ese maestro como algo a lo que se pregunta (`get`, `query`, `set`, `changes`: `ListStore`), para buscar una cosa sin
 *   traerlo entero
 * @property {(kind: string, entries: any[]) => Promise<void>} saveMaster Donde va cada maestro lo sabe quien da el repositorio: esta libreria no
 * @property {(kind: string, change: (entries: any[]) => any[] | void | Promise<any[] | void>) => Promise<void>} updateMaster Lee el maestro, deja que `change` lo cambie y escribe lo que
 *   devuelve (si no devuelve nada, no escribe), sin que nadie escriba entre la lectura y la escritura: por aqui cambian los editores
 * @property {(name: string, change: (json: any) => any | Promise<any>) => Promise<void>} updateFile Lo mismo con un fichero que no es un maestro: `change` recibe lo leido (`null` si no hay) y devuelve lo que
 *   queda, o `undefined` para no escribir
 * @property {(name: string) => Promise<any>} read
 * @property {() => Promise<string[]>} names
 * @property {(name: string) => Promise<void>} [remove] Borra un fichero: lo necesita lo que se limpia con su fichero (`cleans: 'file'`)
 */
