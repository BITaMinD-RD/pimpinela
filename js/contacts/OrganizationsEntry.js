// @ts-check

import { Sources } from './Sources.js';
import { Membership } from './Membership.js';
import { StoreWrite } from './StoreWrite.js';

/**
 * Una entrada: una persona, una organizacion, un equipo, una sede o varias cosas a la vez. Es siempre el mismo objeto, y lo que es lo dicen sus `roles`. Lleva
 * su id, su nombre, sus datos y lo que dijo de ella cada proveedor que la conoce, con su id: eso esta en `sources` (ver `Sources`) y no se toca nunca.
 *
 * `name` y `familyName` van como en una persona: `Soporte` + `N2`. Un equipo sin nombre se llama como su organizacion mas su apellido, asi que arreglar esta arregla
 * de golpe todos sus equipos. Donde esta alguien es una pertenencia (`Membership`): `parentOrganization` solo la resuelve en memoria. Con `lat` y `lon` cumple el
 * contrato de un lugar (`Place.Contract`, de lib/geo) sin depender de nada mas. Sus colores (`color`, como en schema.org) son una lista de `#rrggbb` y el primero es
 * el principal: los de una marca, azul y rojo; un equipo sin los suyos lleva los de su organizacion.
 *
 * @implements {Place.Contract}
 */
export class OrganizationsEntry {
  /** Las partes de una direccion, que se llaman como en schema.org */
  static ADDRESS = /** @type {const} */ (['streetAddress', 'addressLocality', 'postalCode', 'addressRegion', 'addressCountry']);

  /**
   * Lo que es una lista en una entrada, de `{value, type}`: el primero es el principal. `additionalProperty` son datos libres, campo = valor: `type` es el campo, que se puede
   * repetir para dar varios valores. Las etiquetas son uno de esos: `keywords`, separadas por comas. Una jerarquia va en el nombre del campo con puntos (`app.before`) y en una etiqueta con `/`.
   */
  static LISTS = /** @type {const} */ (['telephone', 'email', 'url', 'additionalProperty']);

  /** Los colores que se ofrecen a mano, y los que se reparten entre lo que no tiene ninguno */
  static PALETTE = [
    '#c62828', '#6a1b9a', '#1565c0', '#2e7d32', '#e65100',
    '#00838f', '#827717', '#ad1400', '#4527a0', '#00695c'
  ];

  /** @param {{color?: string[]}} holder Cualquiera que lleve colores: una entrada o una clase de quien use la libreria @returns {string | undefined} Su color principal */
  static colorOf(holder) {
    return holder.color?.[0];
  }

  /**
   * @param {{color?: string[]}} holder Se cambia
   * @param {string | undefined} color El principal; los demas se quedan. Sin el, se van todos
   * @throws {Error} Si no es `#rrggbb`
   */
  static setColor(holder, color) {
    const text = String(color ?? '').trim().toLowerCase();
    if (!text) { delete holder.color; return; }
    if (!/^#[0-9a-f]{6}$/.test(text)) throw new Error('El color es #rrggbb');
    holder.color = [text, ...(holder.color ?? []).slice(1).filter(other => other !== text)];
  }

  /**
   * El campo de la chincheta, la de cada entrada: solo la pone y la quita una persona, nada la pone sola. Que protege lo dice la politica de borrado
   * (`DeletionPolicy`): por defecto, un borrado en cascada no se la lleva aunque se quede sin nada
   */
  static PINNED = 'contacts.pinned';

  /** @param {{additionalProperty?: {value: any, type?: string}[]}} entry @returns {boolean} Si tiene la chincheta puesta */
  static isPinned(entry) {
    return OrganizationsEntry.valuesOf(entry, OrganizationsEntry.PINNED)[0] === true;
  }

  /** @param {{type?: string}} item Un dato libre @returns {boolean} Si es de una aplicacion: su campo lleva punto (`app.before`), y no se escribe a mano */
  static isExtension({ type }) {
    return Boolean(type?.includes('.'));
  }

  /**
   * @param {{additionalProperty?: {value: any, type?: string}[]}} entry
   * @param {string} field
   * @returns {any[]} Lo que dice ese campo, que se puede repetir
   */
  static valuesOf({ additionalProperty = [] }, field) {
    return additionalProperty.filter(item => item.type === field).map(item => item.value);
  }

  /**
   * @param {{additionalProperty?: {value: any, type?: string}[]}} entry Se cambia
   * @param {string} field
   * @param {any[]} values Sin ninguno, el campo se va
   */
  static setValues(entry, field, values) {
    const others = (entry.additionalProperty ?? []).filter(item => item.type !== field);
    const list = [...others, ...values.map(value => ({ value, type: field }))];
    if (list.length) entry.additionalProperty = list; else delete entry.additionalProperty;
  }

  /**
   * @param {{additionalProperty?: {value: string, type?: string}[]}} entry
   * @returns {string[]} Sus etiquetas, sin repetir: `keywords = Cliente, Vip`, en una fila o en varias
   */
  static keywordsOf({ additionalProperty = [] }) {
    return [...new Set(additionalProperty.filter(item => item.type === 'keywords').flatMap(item => String(item.value).split(',')).map(text => text.trim()).filter(Boolean))];
  }

  /**
   * @param {any} value Una lista, o un texto suelto
   * @returns {OrganizationsEntry.Value[]} Sin lo vacio
   */
  static valueList(value) {
    const items = Array.isArray(value) ? value : [{ value }];
    return items.map(item => Sources.clean(/** @type {any} */ ({ value: String(item?.value ?? '').trim(), type: String(item?.type ?? '').trim() || undefined })))
      .filter(/** @param {any} item */ item => item.value);
  }

  /** Cada clase, y el rol que la hace: todas las entradas estan en una coleccion, y cada una dice sus roles */
  static ROLES = /** @type {Record<string, string>} */ ({ persons: 'person', organizations: 'organization', teams: 'team', sites: 'site', users: 'user' });

  /** Los campos que son de un rol y solo valen con el: una entrada que lo pierde los pierde (`withoutFieldsOfMissingRoles`). `userName` y `active` se llaman como en SCIM (RFC 7643, 4.1.1) */
  static ROLE_FIELDS = /** @type {Record<string, readonly string[]>} */ ({ user: ['userName', 'active'] });

  /** @param {{active?: boolean}} entry Un usuario @returns {boolean} Si puede entrar: sin decir nada, si. Es el unico sitio de ese valor por defecto */
  static isActive({ active }) {
    return active !== false;
  }

  /** @param {unknown} userName @returns {string} Con lo que se compara un nombre de usuario: sin espacios a los lados y sin mayusculas */
  static accountKey(userName) {
    return String(userName ?? '').trim().toLowerCase();
  }

  /**
   * @param {Record<string, any>} entry Se cambia
   * @param {readonly string[]} [roles] Los que se cuentan como suyos; sin ellos, los de la entrada
   * @returns {Record<string, any>} La misma, sin los campos de un rol que no tiene (el usuario sin rol `user` no guarda cuenta)
   */
  static withoutFieldsOfMissingRoles(entry, roles = entry.roles ?? []) {
    for (const [role, fields] of Object.entries(OrganizationsEntry.ROLE_FIELDS)) {
      if (!roles.includes(role)) for (const field of fields) delete entry[field];
    }
    return entry;
  }

  /** Las clases que juntan varios roles, de quien use la libreria (`addGroup`): la libreria no trae ninguna */
  static GROUPS = /** @type {Record<string, string[]>} */ ({});

  /**
   * Una clase que junta a varias: sus entradas son las de cualquiera de esos roles, y al guardarlas se quedan con el primero si son nuevas.
   *
   * @param {string} kind La clase, en plural
   * @param {string[]} roles Los roles que la hacen, el primero el de lo nuevo
   */
  static addGroup(kind, roles) {
    OrganizationsEntry.GROUPS[kind] = [...roles];
  }

  /** Como se llama una entrada de los roles de quien use la libreria (`addKind`)
   * @type {Record<string, (entry: any, parentName: string | undefined, parent: any) => string>} */
  static #namers = {};

  /**
   * Una clase mas, de quien use la libreria: sus entradas van en la misma coleccion, con su rol.
   *
   * @param {string} kind La clase, en plural
   * @param {string} role El rol que la hace
   * @param {{nameOf?: (entry: any, parentName: string | undefined, parent: any) => string}} [options] Como se llama con el nombre de su padre (un grupo, con
   *   el de su competicion)
   */
  static addKind(kind, role, { nameOf } = {}) {
    OrganizationsEntry.ROLES[kind] = role;
    if (nameOf) OrganizationsEntry.#namers[role] = nameOf;
  }

  /**
   * Como se llama cada una en una lista, por una sola regla: un equipo sin nombre propio, con el de su organizacion; una persona, nombre y apellido;
   * lo de quien use la libreria, como diga (`addKind`). El padre es el principal (`Membership.groupByMember`).
   *
   * @param {any[]} entries Todas: las que se nombran y sus padres
   * @param {{member: string, memberOf: string, roleName?: string}[]} memberships
   * @returns {Map<string, string>} Por id
   */
  static shownNames(entries, memberships) {
    const byId = new Map(entries.map(e => [e.id, e]));
    const parents = Membership.groupByMember(memberships);
    /** @type {Map<string, string>} */
    const names = new Map();
    /** @param {string} id @param {number} depth @returns {string} */
    const nameOf = (id, depth) => {
      if (names.has(id)) return /** @type {string} */ (names.get(id));
      const entry = byId.get(id);
      if (!entry) return id;
      const parent = parents.has(id) && depth < 6 ? byId.get(/** @type {string} */ (parents.get(id))) : undefined;
      const parentName = parent && nameOf(parent.id, depth + 1);
      const role = entry.roles?.find((/** @type {string} */ r) => OrganizationsEntry.#namers[r]);
      const name = role ? OrganizationsEntry.#namers[role](entry, parentName, parent)
        : OrganizationsEntry.nameOf(entry, entry.roles?.includes('team') ? parentName : undefined);
      names.set(id, name || id);
      return name || id;
    };
    for (const e of entries) nameOf(e.id, 0);
    return names;
  }

  /**
   * @param {{roles?: string[]}} entry
   * @returns {string[]} Las clases a las que pertenece, por alguno de sus roles (las que juntan varios roles, tambien)
   */
  static kindsOf(entry) {
    const roles = entry.roles ?? [];
    return [...new Set([...Object.keys(OrganizationsEntry.ROLES), ...Object.keys(OrganizationsEntry.GROUPS)])]
      .filter(kind => (OrganizationsEntry.rolesOf(kind) ?? []).some(role => roles.includes(role)));
  }

  /**
   * @param {string} kind
   * @returns {string[] | undefined} Los roles que hacen esa clase, el primero el de lo nuevo; nada si no es una clase de entradas
   */
  static rolesOf(kind) {
    return OrganizationsEntry.GROUPS[kind] ?? (OrganizationsEntry.ROLES[kind] ? [OrganizationsEntry.ROLES[kind]] : undefined);
  }

  /**
   * @param {string} kind Una clase
   * @returns {{operator: 'OR', conditions: {role: string}[]}} El filtro de las de esa clase, para buscarlas en un almacen (`ListStore.query`): las que tienen alguno de sus roles
   */
  static filterOf(kind) {
    return { operator: 'OR', conditions: (OrganizationsEntry.rolesOf(kind) ?? []).map(role => ({ role })) };
  }

  /**
   * @param {any[]} entries La coleccion entera
   * @param {string} kind Una clase
   * @returns {any[]} Las de esa clase
   */
  static ofKind(entries, kind) {
    const roles = OrganizationsEntry.rolesOf(kind) ?? [];
    return entries.filter(entry => entry.roles?.some((/** @type {string} */ role) => roles.includes(role)));
  }

  /**
   * Cambia la lista de una clase (o de un maestro que no es una clase) en su almacen (`StoreWrite.change`). En una clase, lo que sale de la lista solo
   * pierde el rol de la clase, y la entrada se va cuando se queda sin ninguno (`withKind`).
   *
   * @param {any} store El de esa clase (`repo.storeOf(kind)`)
   * @param {string} kind
   * @param {(list: any[]) => any[] | void | Promise<any[] | void>} change La lista de ahora y la que queda; sin devolver nada, no se escribe
   * @returns {Promise<void>}
   */
  static async changeKind(store, kind, change) {
    const roles = OrganizationsEntry.rolesOf(kind);
    await StoreWrite.change(store, async entries => {
      const kept = await change(entries);
      return roles && kept ? OrganizationsEntry.withKind(entries, kind, kept) : kept;
    });
  }

  /**
   * La coleccion con esa clase cambiada: lo nuevo toma su rol y lo que falta lo pierde, y una entrada solo desaparece cuando se queda sin ninguno.
   *
   * @param {any[]} entries La coleccion entera
   * @param {string} kind Una clase
   * @param {any[]} list Lo que debe quedar de esa clase
   * @returns {any[]}
   */
  static withKind(entries, kind, list) {
    const roles = OrganizationsEntry.rolesOf(kind) ?? [];
    const before = new Map(entries.map(entry => [entry.id, entry]));
    const given = new Set(list.map(entry => entry.id));
    const others = entries.filter(entry => !given.has(entry.id)).flatMap(entry => {
      if (!entry.roles?.some((/** @type {string} */ role) => roles.includes(role))) return [entry];
      const left = entry.roles.filter((/** @type {string} */ role) => !roles.includes(role));
      return left.length ? [OrganizationsEntry.withoutFieldsOfMissingRoles({ ...entry, roles: left })] : [];
    });
    const stated = (/** @type {any} */ entry) => {
      if (before.has(entry.id) && entry.roles) return entry;
      const known = [...new Set([...(entry.roles ?? []), ...(before.get(entry.id)?.roles ?? [])])];
      return { ...entry, roles: known.some(role => roles.includes(role)) ? known : [...known, roles[0]] };
    };
    return [...others, ...list.map(stated)];
  }

  /**
   * @param {{name?: string, familyName?: string}} entry
   * @returns {string} Nombre y apellido: `Ana Gil`, `Soporte N2`, `Tomates SA`
   */
  static fullName({ name, familyName }) {
    return [name, familyName].filter(Boolean).join(' ');
  }

  /**
   * @param {{name?: string, familyName?: string, sources?: Sources.Source[]}} entry
   * @param {string} [parent] El nombre de lo que cuelga
   * @returns {string} Por orden: su nombre y apellido; si no, el nombre de lo que cuelga mas el apellido; y si no, el que le da su proveedor o su apellido
   */
  static nameOf(entry, parent) {
    if (entry.name) return OrganizationsEntry.fullName(entry);
    return parent ? `${parent} ${entry.familyName ?? ''}`.trim() : Sources.nameOf(entry) ?? entry.familyName ?? '';
  }

  /**
   * Como se llama visto desde fuera de su padre: el padre y lo que lo distingue. Un equipo con apellido es `Tomates SA Soporte N2`; uno sin el, `Tomates SA Ventas`.
   *
   * @param {{name?: string, familyName?: string}} entry
   * @param {string} [parent] El nombre de su padre
   * @returns {string}
   */
  static nameOutside(entry, parent) {
    return parent ? `${parent} ${entry.familyName ?? entry.name ?? ''}`.trim() : OrganizationsEntry.fullName(entry);
  }

  /**
   * @param {{siteId?: string, siteIds?: string[]}} json Una entrada, con una sede suelta (`siteId`, la de un motor) o con la lista
   * @returns {string[]} Sus sedes, la principal primero y sin repetir
   */
  static siteList({ siteId, siteIds }) {
    return [...new Set([siteId, ...(siteIds ?? [])].filter(/** @returns {id is string} */ id => Boolean(id)))];
  }

  /**
   * Lo que cambia en una sede cuando un proveedor da su ficha: la fuente guarda todo lo que dijo y arriba solo se rellena lo que falte, para no pisar lo tuyo.
   *
   * @param {{sources?: Sources.Source[], address?: OrganizationsEntry.Address}} ground Una sede o su json
   * @param {string} provider
   * @param {OrganizationsEntry} extra La ficha que ha dado el proveedor
   * @param {string} fetched AAAA-MM-DD en que se bajo
   * @returns {{sources: Sources.Source[], address?: OrganizationsEntry.Address}} Para aplicar a la sede
   */
  static fetchedPatch(ground, provider, extra, fetched) {
    const dicho = Sources.of(extra, extra.sources[0]?.provider ?? provider);
    const { address, photo } = dicho ?? {};
    const sources = (ground.sources ?? []).map(s => (s === Sources.of(ground, provider)
      ? { ...s, address, photo, fetched } : s));
    return { sources: sources.map(Sources.clean), address: { ...address, ...ground.address } };
  }

  /** @param {string} id @param {Record<string, any>} [fields] @returns {OrganizationsEntry} */
  static team(id, fields = {}) {
    return new OrganizationsEntry({ ...fields, id, roles: ['team'] });
  }

  /** @param {string} id @param {Record<string, any>} [fields] @returns {OrganizationsEntry} */
  static person(id, fields = {}) {
    return new OrganizationsEntry({ ...fields, id, roles: ['person'] });
  }

  /** @param {string} id @param {string} name @param {Record<string, any>} [fields] @returns {OrganizationsEntry} */
  static organization(id, name, fields = {}) {
    return new OrganizationsEntry({ ...fields, id, name, roles: ['organization'] });
  }

  /** @param {Record<string, any> & {id: string, name: string, lat: number, lon: number}} fields @returns {OrganizationsEntry} */
  static site(fields) {
    return new OrganizationsEntry({ ...fields, roles: ['site'] });
  }

  /**
   * @param {Record<string, any>} json Como se guarda; las coordenadas que eran texto pasan a numero
   * @param {Map<string, OrganizationsEntry>} [groups] Donde se busca `parentOrganization`, por id
   * @returns {OrganizationsEntry}
   */
  static fromJSON(json, groups = new Map()) {
    return new OrganizationsEntry({
      ...json, parentOrganization: json.parentOrganization === undefined ? undefined : groups.get(json.parentOrganization),
      ...(json.lat !== undefined && { lat: Number(json.lat), lon: Number(json.lon) })
    });
  }

  /** @type {string} */
  id;

  /** @type {string | undefined} */
  name;

  /** @type {Sources.Source[]} */
  sources;

  /** Sus sedes, ya resueltas, la de por defecto primero */
  /** @type {string[]} */
  siteIds;

  /** Donde esta, ya resuelto: su organizacion o su equipo de ahora */
  /** @type {OrganizationsEntry | undefined} */
  parentOrganization;

  /**
   * @param {Record<string, any> & {id: string}} fields Lo que no conozca se queda tal cual, para no perderlo al guardar
   * @throws {RangeError} Si las coordenadas no existen
   */
  constructor({ sources = [], siteId, siteIds, parentOrganization, ...rest }) {
    if (rest.lat < -90 || rest.lat > 90) throw new RangeError('Latitude must be between -90 and 90');
    if (rest.lon < -180 || rest.lon > 180) throw new RangeError('Longitude must be between -180 and 180');
    Object.assign(this, rest);
    this.sources = sources;
    this.siteIds = OrganizationsEntry.siteList({ siteId, siteIds });
    this.parentOrganization = parentOrganization;
  }

  /** @returns {Record<string, string | string[]>} Su id en cada proveedor que la conoce: `{odoo: '81'}` */
  get refs() {
    return Sources.refsOf(this);
  }

  /** @returns {string} Como la llama el proveedor (el nombre de su primera fuente); vacio si ninguna lo dice */
  get providerName() {
    return Sources.nameOf(this) ?? '';
  }

  /** @returns {string} Ver `nameOf` */
  get displayName() {
    return OrganizationsEntry.nameOf(this, this.parentOrganization?.name);
  }

  /** @returns {string | undefined} Su sede principal: la primera de la lista */
  get siteId() {
    return this.siteIds[0];
  }

  /** @param {string | undefined} id La nueva sede principal: pasa a ser la primera; sin ella, se quita la principal */
  set siteId(id) {
    this.siteIds = id === undefined ? this.siteIds.slice(1) : OrganizationsEntry.siteList({ siteId: id, siteIds: this.siteIds });
  }

  /** @returns {string | undefined} Su sede: la suya y, si no tiene, se sube por el arbol hasta quien la tenga. No se copia */
  get mainSiteId() {
    return this.siteId ?? this.parentOrganization?.mainSiteId;
  }

  /** @returns {OrganizationsEntry | undefined} Lo mas alto de lo que cuelga: de un empleado, `Tomates SA`, no `Tomates SA Ventas` */
  get topOrganization() {
    return this.parentOrganization?.topOrganization ?? this.parentOrganization;
  }

  /** @returns {Record<string, any>} Como se guarda: solo lo que se sabe. Donde esta y sus sedes no van aqui: son pertenencias */
  toJSON() {
    const { parentOrganization, siteIds, meters, ...json } = /** @type {Record<string, any>} */ ({ ...this });
    for (const key of Object.keys(json)) if (json[key] === undefined) delete json[key];
    if (!json.sources?.length) delete json.sources;
    return json;
  }
}

/**
 * @typedef {object} OrganizationsEntry.Value Un telefono, un correo o una web
 * @property {string} value
 * @property {string} [type] El que le pones: `móvil`, `trabajo`
 */

/**
 * @typedef {object} OrganizationsEntry.Address Una direccion, como `PostalAddress` en schema.org
 * @property {string} [streetAddress]
 * @property {string} [addressLocality]
 * @property {string} [postalCode]
 * @property {string} [addressRegion] La provincia o la comunidad
 * @property {string} [addressCountry] El pais, mejor con su codigo ISO: `ES`
 */
