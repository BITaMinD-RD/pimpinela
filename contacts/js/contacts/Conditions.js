// @ts-check

import { Filter } from 'pimpinela-core/Filter.js';
import { Membership } from './Membership.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';

/**
 * What can be asked about an entry and a membership when searching (`ListStore.query`), as data: each condition by its name, and what it checks
 * on the stored json. Those that exist in JMAP for Contacts (RFC 9610, 3.3.1) are named the same and mean the same (`uid`, `kind`, `text`, `name`,
 * `email`, `phone`, `address`); the others are from here, because the standard does not have them: `role`, `source` (the id in another system), `userName`, `active`, `located` and `near`.
 *
 * The fields that can be sorted by (`ListStore.query`, `sort`) are also data, with the same name as the conditions: `ENTRY_SORTS` and `MEMBERSHIP_SORTS`.
 * A field that is not here is `unsupportedSort`.
 *
 * A condition can look at the whole list (`Filter.Whole`: `memberDeep` and `memberOfDeep`, which walk the chain of groups).
 *
 * A new condition is one more line. An adapter that answers one in its engine (an SQL query, an LDAP filter) removes it from what is looked at in memory.
 */

/** The JSContact `kind` (RFC 9553, 2.1.4) of each role: a company is an organization and a department, a group */
export const KIND_OF_ROLE = /** @type {Record<string, string>} */ ({ person: 'individual', organization: 'org', team: 'group', site: 'location', user: 'individual' });

/** @param {any} entry @param {string} list @returns {unknown[]} What one of its lists says (`telephone`, `email`...), with its label */
const listTexts = (entry, list) => (entry[list] ?? []).flatMap((/** @type {any} */ item) => [item?.value, item?.type]);

/** @param {any} entry @returns {unknown[]} The parts of its address */
const addressTexts = entry => Object.values(entry.address ?? {});

/** @param {{lat: number, lon: number}} a @param {{lat: number, lon: number}} b @returns {number} Metros en linea recta */
function metersBetween(a, b) {
  const rad = (/** @type {number} */ degrees) => degrees * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** @type {Filter.Conditions} */
export const ENTRY_CONDITIONS = {
  uid: (entry, id) => entry.id === id,
  kind: (entry, kind) => (entry.roles ?? []).some((/** @type {string} */ role) => KIND_OF_ROLE[role] === kind),
  text: (entry, query) => Filter.hasText([
    entry.name, entry.familyName, ...addressTexts(entry), ...['telephone', 'email', 'url', 'additionalProperty'].flatMap(list => listTexts(entry, list))
  ], query),
  name: (entry, query) => Filter.hasText([entry.name, entry.familyName], query),
  email: (entry, query) => Filter.hasText(listTexts(entry, 'email'), query),
  phone: (entry, query) => Filter.hasText(listTexts(entry, 'telephone'), query),
  address: (entry, query) => Filter.hasText(addressTexts(entry), query),

  // Lo de aqui
  role: (entry, role) => (entry.roles ?? []).includes(role),
  // `{ provider, ref? }`: what that provider knows and, with `ref`, what has that id there
  source: (entry, { provider, ref }) => (entry.sources ?? []).some((/** @type {any} */ s) => s.provider === provider && (ref === undefined || String(s.ref) === String(ref))),
  // The user name (SCIM `userName`, RFC 7643), whole and ignoring case and spaces at the sides; `userName: 'ana'` finds `Ana `
  userName: (entry, userName) => entry.userName !== undefined && OrganizationsEntry.accountKey(entry.userName) === OrganizationsEntry.accountKey(userName),
  // `true`: those that can sign in, `false` the others; whoever does not say it, yes (`OrganizationsEntry.isActive`). It is combined with `role: 'user'`: what is not a user says nothing either
  active: (entry, yes) => OrganizationsEntry.isActive(entry) === yes,
  // `true`: what says where it is; `false`: what does not
  located: (entry, yes) => (Number.isFinite(entry.lat) && Number.isFinite(entry.lon)) === yes,
  // `{ lat, lon, meters }`: what is at that distance or less; what does not say where it is, does not
  near: (entry, { lat, lon, meters }) => Number.isFinite(entry.lat) && Number.isFinite(entry.lon) && metersBetween(entry, { lat, lon }) <= meters
};

/** @type {Filter.Conditions} */
export const MEMBERSHIP_CONDITIONS = {
  member: (membership, id) => membership.member === id,
  memberOf: (membership, id) => membership.memberOf === id,
  roleName: (membership, role) => membership.roleName === role,
  // Along the whole chain (`Membership.reach`), without those that only take part (`Membership.isLoose`). They look at the whole list (`Filter.Whole`)
  // `id`: its own and those of all the groups it is in, going up through all the levels
  memberDeep: { prepare: (list, id) => { const above = Membership.reach(list, id, 'up'); return m => !Membership.isLoose(m) && above.has(m.member); } },
  // `id`: those that enter that group and all those that hang from it, going down through all the levels
  memberOfDeep: { prepare: (list, id) => { const below = Membership.reach(list, id, 'down'); return m => !Membership.isLoose(m) && below.has(m.memberOf); } }
};

/** @type {readonly string[]} The fields of an entry that can be sorted by: those with a single value and a clear order */
export const ENTRY_SORTS = ['name', 'familyName', 'userName', 'lat', 'lon'];

/** @type {readonly string[]} Those of a membership: `position` is the order of a group and `pref`, that of a member (`Membership`) */
export const MEMBERSHIP_SORTS = ['member', 'memberOf', 'roleName', 'position', 'pref'];
