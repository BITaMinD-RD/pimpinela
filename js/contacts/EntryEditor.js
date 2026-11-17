// @ts-check

import { Sources } from './Sources.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';
import { Membership } from './Membership.js';
import { MasterEditor } from './MasterEditor.js';
import { StoreQuery } from './StoreQuery.js';
import { StoreWrite } from './StoreWrite.js';
/** @import { References } from './References.js' */

/**
 * El editor de cualquier entrada: una persona, una organizacion, un equipo, una sede o todo a la vez. Es uno solo, y lo unico que cambia es la clase (`persons`,
 * `teams`...) por la que se le mira. Una entrada puede tener varios roles: quitarle uno no la borra hasta que se queda sin ninguno, y eso lo hace el repositorio.
 *
 * Telefonos, correos y webs son listas de `{value, type}`, y el primero es el principal. Las reglas de cada rol estan en `RULES`, y quien use la
 * libreria puede añadir las de sus roles, con sus textos y lo que hace al guardar (`addRole`).
 */
export class EntryEditor extends MasterEditor {
  /** Lo que exige cada rol a una entrada que lo tenga */
  /** @type {Record<string, (entry: Record<string, any>) => string | null>} */
  static RULES = {
    site: entry => (!entry.name ? 'Falta el nombre' : entry.lat === undefined ? 'Una sede necesita coordenadas' : null),
    organization: entry => (entry.name ? null : 'Falta el nombre'),
    user: entry => (!entry.roles?.includes('person') ? 'Un usuario tiene que ser una persona' : !entry.userName ? 'Falta el nombre de usuario' : null)
  };

  /** Lo que añade cada rol de quien use la libreria
   * @type {Record<string, EntryEditor.Role>} */
  static #roles = {};

  /**
   * @param {string} role
   * @param {EntryEditor.Role} own Sus textos y lo que hace al guardar, que puede rechazar con un error
   */
  static addRole(role, own) {
    EntryEditor.#roles[role] = own;
  }

  /** @type {string} */
  role;

  /**
   * @param {MasterEditor.Stores} repo
   * @param {string} kind La clase por la que se mira: `persons`, `organizations`, `teams`, `sites`
   * @param {{newId?: () => string, links?: References}} [options]
   */
  constructor(repo, kind, { newId = MasterEditor.randomId, links } = {}) {
    const role = OrganizationsEntry.ROLES[kind];
    super(repo, kind, { texts: ['name', 'familyName', 'notes', 'image', 'taxID', ...(EntryEditor.#roles[role]?.texts ?? [])], newId });
    this.role = role;
    if (links) this.links = links;
  }

  /**
   * @param {number | string | undefined | null} value Como viene del formulario: con coma decimal tambien vale
   * @returns {number | undefined} Vacia es que no se sabe
   */
  static #coordinate(value) {
    const text = String(value ?? '').trim().replace(',', '.');
    return text === '' ? undefined : Number(text);
  }

  /** @returns {Promise<any[]>} Por el nombre que se ve */
  async list() {
    const [entries, organizations, memberships] = await Promise.all([this.kind, 'organizations', 'memberships'].map(kind => StoreQuery.all(this.repo.storeOf(kind))));
    const groups = Membership.groupByMember(memberships);
    const shown = new Map(entries.map(e => [e.id, OrganizationsEntry.nameOf(e, organizations.find(o => o.id === groups.get(e.id))?.name)]));
    return entries.sort((a, b) => (shown.get(a.id) ?? '').localeCompare(shown.get(b.id) ?? '', 'es'));
  }

  /**
   * Donde esta es una pertenencia: solo se escribe cuando ya se sabe su id, y solo cambia la de ahora: las de otros periodos se quedan.
   *
   * @param {string} id
   * @param {MasterEditor.Values} values `parentOrganization`: vacia, deja de estar en ninguna. `site`: una sede que se suma
   */
  async #place(id, values) {
    const parent = 'parentOrganization' in values ? String(values.parentOrganization ?? '').trim() : undefined;
    const site = String(values.site ?? '').trim();
    await StoreWrite.change(this.repo.storeOf('memberships'), memberships => {
      const placed = parent === undefined ? memberships : Membership.placed(memberships, id, parent, MasterEditor.randomId());
      const withSite = site ? [...placed, { id: MasterEditor.randomId(), member: site, memberOf: id, position: Membership.nextPosition(placed, id) }] : placed;
      return withSite !== memberships ? withSite : undefined;
    });
  }

  /** @param {string} id @param {MasterEditor.Values} values @returns {Promise<any>} */
  async save(id, values) {
    const saved = await super.save(id, values);
    await this.#place(id, values);
    return saved;
  }

  /** @param {MasterEditor.Values} values @returns {Promise<any>} */
  async create(values) {
    const made = await super.create(values);
    await this.#place(made.id, values);
    return made;
  }

  /**
   * @param {Record<string, any>} entry
   * @returns {Sources.Source} Lo apuntado a mano, y si tiene coordenadas, con ellas
   */
  surveyOf(entry) {
    return Sources.clean({ ...super.surveyOf(entry), lat: entry.lat, lon: entry.lon });
  }

  /**
   * @param {Record<string, any>} entry
   * @param {Record<string, any>} values
   * @param {{creating?: boolean}} [options]
   */
  async applyOwn(entry, values, options = {}) {
    const parent = String(values.parentOrganization ?? '').trim();
    // Su padre es otra entrada: una organizacion, un equipo, la clase de quien use la libreria
    if (parent && (parent === entry.id || !await StoreQuery.one(this.repo.storeOf('entries'), parent))) throw new Error(`No hay ninguna entrada ${parent}`);
    // Un equipo se llama como su organizacion, asi que puede no tener nombre propio
    const named = entry.name || entry.familyName || Sources.nameOf(/** @type {any} */ (entry)) || parent;
    if (!named && (options.creating || this.role !== 'team')) throw new Error('Falta el nombre');
    if ('name' in values) delete entry.guessed;   // un nombre puesto a mano ya no es una apuesta

    this.applyLists(entry, values);
    this.applyColor(entry, values);
    this.applyAddress(entry, values);
    for (const key of OrganizationsEntry.ADDRESS) {
      if (!(key in values)) continue;
      entry.address = Sources.clean(/** @type {any} */ ({ ...entry.address, [key]: String(values[key] ?? '').trim() || undefined }));
      if (!Object.keys(entry.address).length) delete entry.address;
    }

    if ('lat' in values || 'lon' in values) {
      const written = { lat: EntryEditor.#coordinate(values.lat), lon: EntryEditor.#coordinate(values.lon) };
      if (written.lat === undefined && written.lon === undefined) { if (this.role !== 'site') { delete entry.lat; delete entry.lon; } }
      else {
        const lat = Number(written.lat ?? entry.lat);
        const lon = Number(written.lon ?? entry.lon);
        if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new Error('La latitud tiene que estar entre -90 y 90');
        if (!Number.isFinite(lon) || lon < -180 || lon > 180) throw new Error('La longitud tiene que estar entre -180 y 180');
        entry.lat = lat;
        entry.lon = lon;
      }
    }

    if ('roles' in values) {
      if (values.roles?.length) entry.roles = [...values.roles];
      else if (!options.creating) throw new Error('Tiene que tener algún rol');
    }

    const roles = new Set([...(entry.roles ?? []), this.role]);
    OrganizationsEntry.withoutFieldsOfMissingRoles(entry, [...roles]);
    for (const role of roles) {
      await EntryEditor.#roles[role]?.apply?.(entry, values, this.repo);
      const broken = EntryEditor.RULES[role]?.(entry);
      if (broken) throw new Error(broken);
    }
  }

  /**
   * Una sola entrada al final: el que se queda suma los roles del otro, que desaparece del todo.
   *
   * @param {string} keepId
   * @param {string} dropId
   * @returns {Promise<Record<string, any> & {files: string[]}>}
   */
  async merge(keepId, dropId) {
    await StoreWrite.change(this.repo.storeOf(this.kind), entries => {
      const keep = entries.find(e => e.id === keepId);
      const drop = entries.find(e => e.id === dropId);
      if (!keep || !drop || keepId === dropId) return;
      keep.roles = [...new Set([...(keep.roles ?? []), ...(drop.roles ?? [])])];
      if (keep.address && drop.address) keep.address = { ...drop.address, ...keep.address };   // lo que le falta al que se queda
      // Los datos libres de los dos; lo de una aplicacion que ya tenga el que se queda, manda el suyo
      const own = keep.additionalProperty ?? [];
      const joined = [...own, ...(drop.additionalProperty ?? []).filter((/** @type {any} */ item) => !own.some((/** @type {any} */ mine) => mine.type === item.type && (mine.value === item.value || OrganizationsEntry.isExtension(item))))];
      if (joined.length) keep.additionalProperty = joined;
      drop.roles = [this.role];
      return entries;
    });
    const summary = await super.merge(keepId, dropId);
    // Si los dos tenian lo mismo (los dos de un mismo grupo, con el mismo rol: una sede con dos equipos fundidos), una sola vez; un rol distinto en el mismo
    // grupo es otra pertenencia. Y nadie es miembro de si mismo: fundir un equipo con su organizacion no deja una que se apunte a si misma
    await StoreWrite.change(this.repo.storeOf('memberships'), memberships => {
      const seen = new Set();
      const unique = memberships.filter(m => {
        const key = `${m.member}|${m.memberOf}|${m.roleName ?? ''}`;
        if (m.member === m.memberOf || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      return unique.length < memberships.length ? unique : undefined;
    });
    return summary;
  }
}

/**
 * @typedef {object} EntryEditor.Role
 * @property {string[]} [texts] Sus textos libres, ademas de los de todas
 * @property {(entry: Record<string, any>, values: MasterEditor.Values, repo: MasterEditor.Stores) => void | Promise<void>} [apply] Lo suyo al guardar: cambia la
 *   entrada, o lanza un error si no vale
 */

// La cuenta de un usuario: su nombre (unico entre los usuarios, sin contar mayusculas) y si esta activo. Nunca una contraseña: el editor solo escribe lo que conoce
EntryEditor.addRole('user', {
  async apply(entry, values, repo) {
    if ('userName' in values) {
      const userName = String(values.userName ?? '').trim();
      if (userName) entry.userName = userName; else delete entry.userName;
      // Se pregunta al almacen de los usuarios, sin leerlos todos
      if (userName && (await repo.storeOf('users').query({ filter: { userName } })).ids.some((/** @type {string} */ id) => id !== entry.id)) throw new Error(`Ya hay un usuario ${userName}`);
    }
    if ('active' in values) {
      if (values.active === null || values.active === undefined) delete entry.active;
      else if (typeof values.active !== 'boolean') throw new Error('Activo es verdadero o falso');
      else entry.active = values.active;
    }
  }
});
