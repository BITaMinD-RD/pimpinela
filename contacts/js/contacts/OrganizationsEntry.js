// @ts-check

import { Sources } from 'pimpinela-core/Sources.js';
import { Membership } from './Membership.js';
import { StoreWrite } from 'pimpinela-core/StoreWrite.js';

/**
 * An entry: a person, an organization, a team, a site or several things at once. It is always the same object, and what it is is said by its `roles`. It carries
 * its id, its name, its data and what each provider that knows it said about it, with its id there: that is in `sources` (see `Sources`) and is never touched.
 *
 * `name` and `familyName` work as in a person: `Soporte` + `N2`. A team without a name is called like its organization plus its family name, so fixing this one fixes
 * all its teams at once. Where someone is is a membership (`Membership`): `parentOrganization` only resolves it in memory. With `lat` and `lon` it meets the
 * contract of a place (`Place.Contract`, from lib/geo) without depending on anything else. Its colors (`color`, as in schema.org) are a list of `#rrggbb` and the first one is
 * the main one: those of a brand, blue and red; a team without its own carries those of its organization.
 *
 * @implements {Place.Contract}
 */
export class OrganizationsEntry {
  /** The parts of an address, named as in schema.org */
  static ADDRESS = /** @type {const} */ (['streetAddress', 'addressLocality', 'postalCode', 'addressRegion', 'addressCountry']);

  /**
   * What is a list in an entry, of `{value, type}`: the first one is the main one. `additionalProperty` is free-form data, field = value: `type` is the field, which can be
   * repeated to give several values. Tags are one of those: `keywords`, separated by commas. A hierarchy goes in the field name with dots (`app.before`) and in a tag with `/`.
   */
  static LISTS = /** @type {const} */ (['telephone', 'email', 'url', 'additionalProperty']);

  /** The colors offered by hand, and those handed out among what has none */
  static PALETTE = [
    '#c62828', '#6a1b9a', '#1565c0', '#2e7d32', '#e65100',
    '#00838f', '#827717', '#ad1400', '#4527a0', '#00695c'
  ];

  /** @param {{color?: string[]}} holder Anyone that carries colors: an entry or a kind of whoever uses the library @returns {string | undefined} Its main color */
  static colorOf(holder) {
    return holder.color?.[0];
  }

  /**
   * @param {{color?: string[]}} holder It is changed
   * @param {string | undefined} color The main one; the others stay. Without it, all go away
   * @throws {Error} If it is not `#rrggbb`
   */
  static setColor(holder, color) {
    const text = String(color ?? '').trim().toLowerCase();
    if (!text) { delete holder.color; return; }
    if (!/^#[0-9a-f]{6}$/.test(text)) throw new Error('El color es #rrggbb');
    holder.color = [text, ...(holder.color ?? []).slice(1).filter(other => other !== text)];
  }

  /**
   * The pin field, that of each entry: only a person sets and removes it, nothing sets it by itself. What it protects is said by the deletion policy
   * (`DeletionPolicy`): by default, a cascade deletion does not take it even if it is left with nothing
   */
  static PINNED = 'contacts.pinned';

  /** @param {{additionalProperty?: {value: any, type?: string}[]}} entry @returns {boolean} Whether it has the pin set */
  static isPinned(entry) {
    return OrganizationsEntry.valuesOf(entry, OrganizationsEntry.PINNED)[0] === true;
  }

  /** @param {{type?: string}} item A free-form datum @returns {boolean} Whether it belongs to an application: its field carries a dot (`app.before`), and it is not written by hand */
  static isExtension({ type }) {
    return Boolean(type?.includes('.'));
  }

  /**
   * @param {{additionalProperty?: {value: any, type?: string}[]}} entry
   * @param {string} field
   * @returns {any[]} What that field says, which can be repeated
   */
  static valuesOf({ additionalProperty = [] }, field) {
    return additionalProperty.filter(item => item.type === field).map(item => item.value);
  }

  /**
   * @param {{additionalProperty?: {value: any, type?: string}[]}} entry It is changed
   * @param {string} field
   * @param {any[]} values Without any, the field goes away
   */
  static setValues(entry, field, values) {
    const others = (entry.additionalProperty ?? []).filter(item => item.type !== field);
    const list = [...others, ...values.map(value => ({ value, type: field }))];
    if (list.length) entry.additionalProperty = list; else delete entry.additionalProperty;
  }

  /**
   * @param {{additionalProperty?: {value: string, type?: string}[]}} entry
   * @returns {string[]} Its tags, without repeats: `keywords = Cliente, Vip`, in one row or several
   */
  static keywordsOf({ additionalProperty = [] }) {
    return [...new Set(additionalProperty.filter(item => item.type === 'keywords').flatMap(item => String(item.value).split(',')).map(text => text.trim()).filter(Boolean))];
  }

  /**
   * @param {any} value A list, or a loose text
   * @returns {OrganizationsEntry.Value[]} Without the empty ones
   */
  static valueList(value) {
    const items = Array.isArray(value) ? value : [{ value }];
    return items.map(item => Sources.clean(/** @type {any} */ ({ value: String(item?.value ?? '').trim(), type: String(item?.type ?? '').trim() || undefined })))
      .filter(/** @param {any} item */ item => item.value);
  }

  /** Each kind, and the role that makes it: all entries are in one collection, and each says its roles */
  static ROLES = /** @type {Record<string, string>} */ ({ persons: 'person', organizations: 'organization', teams: 'team', sites: 'site', users: 'user' });

  /** The fields that belong to a role and are only valid with it: an entry that loses it loses them (`withoutFieldsOfMissingRoles`). `userName` and `active` are named as in SCIM (RFC 7643, 4.1.1) */
  static ROLE_FIELDS = /** @type {Record<string, readonly string[]>} */ ({ user: ['userName', 'active'] });

  /** @param {{active?: boolean}} entry A user @returns {boolean} Whether it can sign in: saying nothing, yes. It is the only place of that default value */
  static isActive({ active }) {
    return active !== false;
  }

  /** @param {unknown} userName @returns {string} What a user name is compared by: without spaces at the sides and without capitals */
  static accountKey(userName) {
    return String(userName ?? '').trim().toLowerCase();
  }

  /**
   * @param {Record<string, any>} entry It is changed
   * @param {readonly string[]} [roles] Those counted as its own; without them, those of the entry
   * @returns {Record<string, any>} The same one, without the fields of a role it does not have (a user without the `user` role keeps no account)
   */
  static withoutFieldsOfMissingRoles(entry, roles = entry.roles ?? []) {
    for (const [role, fields] of Object.entries(OrganizationsEntry.ROLE_FIELDS)) {
      if (!roles.includes(role)) for (const field of fields) delete entry[field];
    }
    return entry;
  }

  /** The kinds that join several roles, from whoever uses the library (`addGroup`): the library brings none */
  static GROUPS = /** @type {Record<string, string[]>} */ ({});

  /**
   * A kind that joins several: its entries are those of any of those roles, and on saving them the new ones get the first one.
   *
   * @param {string} kind The kind, in plural
   * @param {string[]} roles The roles that make it, the first one that of what is new
   */
  static addGroup(kind, roles) {
    OrganizationsEntry.GROUPS[kind] = [...roles];
  }

  /** What an entry is called, for the roles of whoever uses the library (`addKind`)
   * @type {Record<string, (entry: any, parentName: string | undefined, parent: any) => string>} */
  static #namers = {};

  /**
   * One more kind, from whoever uses the library: its entries go in the same collection, with their role.
   *
   * @param {string} kind The kind, in plural
   * @param {string} role The role that makes it
   * @param {{nameOf?: (entry: any, parentName: string | undefined, parent: any) => string}} [options] How it is called with its parent's name (a group, with
   *   that of its competition)
   */
  static addKind(kind, role, { nameOf } = {}) {
    OrganizationsEntry.ROLES[kind] = role;
    if (nameOf) OrganizationsEntry.#namers[role] = nameOf;
  }

  /**
   * What each one is called in a list, by a single rule: a team without a name of its own, with that of its organization; a person, name and family name;
   * that of whoever uses the library, as they say (`addKind`). The parent is the main one (`Membership.groupByMember`).
   *
   * @param {any[]} entries All of them: those that are named and their parents
   * @param {{member: string, memberOf: string, roleName?: string}[]} memberships
   * @returns {Map<string, string>} By id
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
   * @returns {string[]} The kinds it belongs to, through any of its roles (those that join several roles too)
   */
  static kindsOf(entry) {
    const roles = entry.roles ?? [];
    return [...new Set([...Object.keys(OrganizationsEntry.ROLES), ...Object.keys(OrganizationsEntry.GROUPS)])]
      .filter(kind => (OrganizationsEntry.rolesOf(kind) ?? []).some(role => roles.includes(role)));
  }

  /**
   * @param {string} kind
   * @returns {string[] | undefined} The roles that make that kind, the first one that of what is new; nothing if it is not a kind of entries
   */
  static rolesOf(kind) {
    return OrganizationsEntry.GROUPS[kind] ?? (OrganizationsEntry.ROLES[kind] ? [OrganizationsEntry.ROLES[kind]] : undefined);
  }

  /**
   * @param {string} kind A kind
   * @returns {{operator: 'OR', conditions: {role: string}[]}} The filter of those of that kind, to look for them in a store (`ListStore.query`): those that have any of its roles
   */
  static filterOf(kind) {
    return { operator: 'OR', conditions: (OrganizationsEntry.rolesOf(kind) ?? []).map(role => ({ role })) };
  }

  /**
   * @param {any[]} entries The whole collection
   * @param {string} kind A kind
   * @returns {any[]} Those of that kind
   */
  static ofKind(entries, kind) {
    const roles = OrganizationsEntry.rolesOf(kind) ?? [];
    return entries.filter(entry => entry.roles?.some((/** @type {string} */ role) => roles.includes(role)));
  }

  /**
   * Changes the list of a kind (or of a master that is not a kind) in its store (`StoreWrite.change`). In a kind, what leaves the list only
   * loses the role of the kind, and the entry goes away when it is left with none (`withKind`).
   *
   * @param {any} store That of the kind (`repo.storeOf(kind)`)
   * @param {string} kind
   * @param {(list: any[]) => any[] | void | Promise<any[] | void>} change The current list and the one that remains; returning nothing, nothing is written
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
   * The collection with that kind changed: what is new takes its role and what is missing loses it, and an entry only disappears when it is left with none.
   *
   * @param {any[]} entries The whole collection
   * @param {string} kind A kind
   * @param {any[]} list What must remain of that kind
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
   * @returns {string} Name and family name: `Ana Gil`, `Soporte N2`, `Tomates SA`
   */
  static fullName({ name, familyName }) {
    return [name, familyName].filter(Boolean).join(' ');
  }

  /**
   * @param {{name?: string, familyName?: string, sources?: Sources.Source[]}} entry
   * @param {string} [parent] The name of what it hangs from
   * @returns {string} In order: its name and family name; otherwise, the name of what it hangs from plus the family name; and otherwise, the one its provider gives or its family name
   */
  static nameOf(entry, parent) {
    if (entry.name) return OrganizationsEntry.fullName(entry);
    return parent ? `${parent} ${entry.familyName ?? ''}`.trim() : Sources.nameOf(entry) ?? entry.familyName ?? '';
  }

  /**
   * What it is called seen from outside its parent: the parent and what tells it apart. A team with a family name is `Tomates SA Soporte N2`; one without it, `Tomates SA Ventas`.
   *
   * @param {{name?: string, familyName?: string}} entry
   * @param {string} [parent] The name of its parent
   * @returns {string}
   */
  static nameOutside(entry, parent) {
    return parent ? `${parent} ${entry.familyName ?? entry.name ?? ''}`.trim() : OrganizationsEntry.fullName(entry);
  }

  /**
   * @param {{siteId?: string, siteIds?: string[]}} json An entry, with a loose site (`siteId`, that of an engine) or with the list
   * @returns {string[]} Its sites, the main one first and without repeats
   */
  static siteList({ siteId, siteIds }) {
    return [...new Set([siteId, ...(siteIds ?? [])].filter(/** @returns {id is string} */ id => Boolean(id)))];
  }

  /**
   * What changes in a site when a provider gives its record: the source keeps everything it said and above only what is missing is filled in, so as not to overwrite what is yours.
   *
   * @param {{sources?: Sources.Source[], address?: OrganizationsEntry.Address}} ground A site or its json
   * @param {string} provider
   * @param {OrganizationsEntry} extra The record the provider gave
   * @param {string} fetched YYYY-MM-DD on which it was downloaded
   * @returns {{sources: Sources.Source[], address?: OrganizationsEntry.Address}} To apply to the site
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
   * @param {Record<string, any>} json As it is stored; coordinates that were text become numbers
   * @param {Map<string, OrganizationsEntry>} [groups] Where `parentOrganization` is looked up, by id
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

  /** Its sites, already resolved, the default one first */
  /** @type {string[]} */
  siteIds;

  /** Where it is, already resolved: its organization or its current team */
  /** @type {OrganizationsEntry | undefined} */
  parentOrganization;

  /**
   * @param {Record<string, any> & {id: string}} fields What it does not know stays as it is, so as not to lose it on saving
   * @throws {RangeError} If the coordinates do not exist
   */
  constructor({ sources = [], siteId, siteIds, parentOrganization, ...rest }) {
    if (rest.lat < -90 || rest.lat > 90) throw new RangeError('Latitude must be between -90 and 90');
    if (rest.lon < -180 || rest.lon > 180) throw new RangeError('Longitude must be between -180 and 180');
    Object.assign(this, rest);
    this.sources = sources;
    this.siteIds = OrganizationsEntry.siteList({ siteId, siteIds });
    this.parentOrganization = parentOrganization;
  }

  /** @returns {Record<string, string | string[]>} Its id in each provider that knows it: `{odoo: '81'}` */
  get refs() {
    return Sources.refsOf(this);
  }

  /** @returns {string} What the provider calls it (the name of its first source); empty if none says it */
  get providerName() {
    return Sources.nameOf(this) ?? '';
  }

  /** @returns {string} See `nameOf` */
  get displayName() {
    return OrganizationsEntry.nameOf(this, this.parentOrganization?.name);
  }

  /** @returns {string | undefined} Its main site: the first of the list */
  get siteId() {
    return this.siteIds[0];
  }

  /** @param {string | undefined} id The new main site: it becomes the first; without it, the main one is removed */
  set siteId(id) {
    this.siteIds = id === undefined ? this.siteIds.slice(1) : OrganizationsEntry.siteList({ siteId: id, siteIds: this.siteIds });
  }

  /** @returns {string | undefined} Its site: its own and, if it has none, it climbs the tree until whoever has one. It is not copied */
  get mainSiteId() {
    return this.siteId ?? this.parentOrganization?.mainSiteId;
  }

  /** @returns {OrganizationsEntry | undefined} The highest of what it hangs from: of an employee, `Tomates SA`, not `Tomates SA Ventas` */
  get topOrganization() {
    return this.parentOrganization?.topOrganization ?? this.parentOrganization;
  }

  /** @returns {Record<string, any>} As it is stored: only what is known. Where it is and its sites do not go here: they are memberships */
  toJSON() {
    const { parentOrganization, siteIds, meters, ...json } = /** @type {Record<string, any>} */ ({ ...this });
    for (const key of Object.keys(json)) if (json[key] === undefined) delete json[key];
    if (!json.sources?.length) delete json.sources;
    return json;
  }
}

/**
 * @typedef {object} OrganizationsEntry.Value A phone, an email or a website
 * @property {string} value
 * @property {string} [type] What you call it: `móvil`, `trabajo`
 */

/**
 * @typedef {object} OrganizationsEntry.Address An address, as `PostalAddress` in schema.org
 * @property {string} [streetAddress]
 * @property {string} [addressLocality]
 * @property {string} [postalCode]
 * @property {string} [addressRegion] The province or the region
 * @property {string} [addressCountry] The country, better with its ISO code: `ES`
 */
