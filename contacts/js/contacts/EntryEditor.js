// @ts-check

import { Sources } from 'pimpinela-core/Sources.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';
import { Membership } from './Membership.js';
import { MasterEditor } from './MasterEditor.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
import { StoreWrite } from 'pimpinela-core/StoreWrite.js';
/** @import { References } from './References.js' */

/**
 * The editor of any entry: a person, an organization, a team, a site or everything at once. It is a single one, and the only thing that changes is the kind (`persons`,
 * `teams`...) through which it is looked at. An entry can have several roles: removing one does not delete it until it is left with none, and the repository does that.
 *
 * Phones, emails and websites are lists of `{value, type}`, and the first one is the main one. The rules of each role are in `RULES`, and whoever uses the
 * library can add those of their roles, with their texts and what they do on saving (`addRole`).
 */
export class EntryEditor extends MasterEditor {
  /** What each role demands of an entry that has it */
  /** @type {Record<string, (entry: Record<string, any>) => string | null>} */
  static RULES = {
    site: entry => (!entry.name ? 'Falta el nombre' : entry.lat === undefined ? 'Una sede necesita coordenadas' : null),
    organization: entry => (entry.name ? null : 'Falta el nombre'),
    user: entry => (!entry.roles?.includes('person') ? 'Un usuario tiene que ser una persona' : !entry.userName ? 'Falta el nombre de usuario' : null)
  };

  /** What each role adds, from whoever uses the library
   * @type {Record<string, EntryEditor.Role>} */
  static #roles = {};

  /**
   * @param {string} role
   * @param {EntryEditor.Role} own Their texts and what they do on saving, which can reject with an error
   */
  static addRole(role, own) {
    EntryEditor.#roles[role] = own;
  }

  /** @type {string} */
  role;

  /**
   * @param {MasterEditor.Stores} repo
   * @param {string} kind The kind it is looked at through: `persons`, `organizations`, `teams`, `sites`
   * @param {{newId?: () => string, links?: References}} [options]
   */
  constructor(repo, kind, { newId = MasterEditor.randomId, links } = {}) {
    const role = OrganizationsEntry.ROLES[kind];
    super(repo, kind, { texts: ['name', 'familyName', 'notes', 'image', 'taxID', ...(EntryEditor.#roles[role]?.texts ?? [])], newId });
    this.role = role;
    if (links) this.links = links;
  }

  /**
   * @param {number | string | undefined | null} value As it comes from the form: a decimal comma is also valid
   * @returns {number | undefined} Empty means it is not known
   */
  static #coordinate(value) {
    const text = String(value ?? '').trim().replace(',', '.');
    return text === '' ? undefined : Number(text);
  }

  /** @returns {Promise<any[]>} By the name that shows */
  async list() {
    const [entries, organizations, memberships] = await Promise.all([this.kind, 'organizations', 'memberships'].map(kind => StoreQuery.all(this.repo.storeOf(kind))));
    const groups = Membership.groupByMember(memberships);
    const shown = new Map(entries.map(e => [e.id, OrganizationsEntry.nameOf(e, organizations.find(o => o.id === groups.get(e.id))?.name)]));
    return entries.sort((a, b) => (shown.get(a.id) ?? '').localeCompare(shown.get(b.id) ?? '', 'es'));
  }

  /**
   * Where it is is a membership: it is only written when its id is already known, and only the current one changes: those of other periods stay.
   *
   * @param {string} id
   * @param {MasterEditor.Values} values `parentOrganization`: empty, it stops being in any. `site`: a site that is added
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
   * @returns {Sources.Source} What was noted by hand, and if it has coordinates, with them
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
    // Its parent is another entry: an organization, a team, the kind of whoever uses the library
    if (parent && (parent === entry.id || !await StoreQuery.one(this.repo.storeOf('entries'), parent))) throw new Error(`No hay ninguna entrada ${parent}`);
    // A team is called like its organization, so it may have no name of its own
    const named = entry.name || entry.familyName || Sources.nameOf(/** @type {any} */ (entry)) || parent;
    if (!named && (options.creating || this.role !== 'team')) throw new Error('Falta el nombre');
    if ('name' in values) delete entry.guessed;   // a name set by hand is no longer a guess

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
   * A single entry at the end: the one that stays adds the roles of the other, which disappears completely.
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
      if (keep.address && drop.address) keep.address = { ...drop.address, ...keep.address };   // what the one that stays lacks
      // The free-form data of both; of what belongs to an application that the one that stays already has, its own rules
      const own = keep.additionalProperty ?? [];
      const joined = [...own, ...(drop.additionalProperty ?? []).filter((/** @type {any} */ item) => !own.some((/** @type {any} */ mine) => mine.type === item.type && (mine.value === item.value || OrganizationsEntry.isExtension(item))))];
      if (joined.length) keep.additionalProperty = joined;
      drop.roles = [this.role];
      return entries;
    });
    const summary = await super.merge(keepId, dropId);
    // If both had the same (both in the same group, with the same role: a site with two merged teams), only once; a different role in the same
    // group is another membership. And nobody is a member of themselves: merging a team with its organization does not leave one pointing at itself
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
 * @property {string[]} [texts] Their free-form texts, besides those of all
 * @property {(entry: Record<string, any>, values: MasterEditor.Values, repo: MasterEditor.Stores) => void | Promise<void>} [apply] What is its own on saving: it changes the
 *   entry, or throws an error if it is not valid
 */

// The account of a user: its name (unique among users, ignoring case) and whether it is active. Never a password: the editor only writes what it knows
EntryEditor.addRole('user', {
  async apply(entry, values, repo) {
    if ('userName' in values) {
      const userName = String(values.userName ?? '').trim();
      if (userName) entry.userName = userName; else delete entry.userName;
      // The users store is asked, without reading them all
      if (userName && (await repo.storeOf('users').query({ filter: { userName } })).ids.some((/** @type {string} */ id) => id !== entry.id)) throw new Error(`Ya hay un usuario ${userName}`);
    }
    if ('active' in values) {
      if (values.active === null || values.active === undefined) delete entry.active;
      else if (typeof values.active !== 'boolean') throw new Error('Activo es verdadero o falso');
      else entry.active = values.active;
    }
  }
});
