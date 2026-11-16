// @ts-check

import { Filter } from './Filter.js';
import { Membership } from './Membership.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';

/**
 * Lo que se puede preguntar de una entrada y de una pertenencia al buscar (`ListStore.query`), como datos: cada condicion por su nombre, y lo que comprueba
 * sobre el json guardado. Las que existen en JMAP for Contacts (RFC 9610, 3.3.1) se llaman igual y quieren decir lo mismo (`uid`, `kind`, `text`, `name`,
 * `email`, `phone`, `address`); las demas son de aqui, porque el estandar no las tiene: `role`, `source` (el id en otro sistema), `userName`, `active`, `located` y `near`.
 *
 * Por que campos se puede ordenar (`ListStore.query`, `sort`) tambien son datos, con el mismo nombre que las condiciones: `ENTRY_SORTS` y `MEMBERSHIP_SORTS`.
 * Un campo que no esta aqui es `unsupportedSort`.
 *
 * Una condicion puede mirar la lista entera (`Filter.Whole`: `memberDeep` y `memberOfDeep`, que recorren la cadena de grupos).
 *
 * Una condicion nueva es una linea mas. Un adaptador que conteste una en su motor (una consulta de SQL, un filtro de LDAP) la quita de lo que se mira en memoria.
 */

/** El `kind` de JSContact (RFC 9553, 2.1.4) de cada rol: una empresa es una organizacion y un departamento, un grupo */
export const KIND_OF_ROLE = /** @type {Record<string, string>} */ ({ person: 'individual', organization: 'org', team: 'group', site: 'location', user: 'individual' });

/** @param {any} entry @param {string} list @returns {unknown[]} Lo que dice una de sus listas (`telephone`, `email`...), con su etiqueta */
const listTexts = (entry, list) => (entry[list] ?? []).flatMap((/** @type {any} */ item) => [item?.value, item?.type]);

/** @param {any} entry @returns {unknown[]} Las partes de su direccion */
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
  // `{ provider, ref? }`: lo que ese proveedor conoce y, con `ref`, lo que alli tiene ese id
  source: (entry, { provider, ref }) => (entry.sources ?? []).some((/** @type {any} */ s) => s.provider === provider && (ref === undefined || String(s.ref) === String(ref))),
  // El nombre de usuario (SCIM `userName`, RFC 7643), entero y sin mayusculas ni espacios a los lados; `userName: 'ana'` encuentra a `Ana `
  userName: (entry, userName) => entry.userName !== undefined && OrganizationsEntry.accountKey(entry.userName) === OrganizationsEntry.accountKey(userName),
  // `true`: los que pueden entrar, `false` los demas; quien no lo dice, si (`OrganizationsEntry.isActive`). Se junta con `role: 'user'`: lo que no es un usuario tampoco dice nada
  active: (entry, yes) => OrganizationsEntry.isActive(entry) === yes,
  // `true`: lo que dice donde esta; `false`: lo que no
  located: (entry, yes) => (Number.isFinite(entry.lat) && Number.isFinite(entry.lon)) === yes,
  // `{ lat, lon, meters }`: lo que esta a esa distancia o menos; lo que no dice donde esta, no
  near: (entry, { lat, lon, meters }) => Number.isFinite(entry.lat) && Number.isFinite(entry.lon) && metersBetween(entry, { lat, lon }) <= meters
};

/** @type {Filter.Conditions} */
export const MEMBERSHIP_CONDITIONS = {
  member: (membership, id) => membership.member === id,
  memberOf: (membership, id) => membership.memberOf === id,
  roleName: (membership, role) => membership.roleName === role,
  // A lo largo de toda la cadena (`Membership.reach`), sin las que solo participan (`Membership.isLoose`). Miran la lista entera (`Filter.Whole`)
  // `id`: las suyas y las de todos los grupos en los que esta, subiendo por todos los niveles
  memberDeep: { prepare: (list, id) => { const above = Membership.reach(list, id, 'up'); return m => !Membership.isLoose(m) && above.has(m.member); } },
  // `id`: las que entran en ese grupo y en todos los que cuelgan de el, bajando por todos los niveles
  memberOfDeep: { prepare: (list, id) => { const below = Membership.reach(list, id, 'down'); return m => !Membership.isLoose(m) && below.has(m.memberOf); } }
};

/** @type {readonly string[]} Los campos de una entrada por los que se puede ordenar: los que tienen un solo valor y un orden claro */
export const ENTRY_SORTS = ['name', 'familyName', 'userName', 'lat', 'lon'];

/** @type {readonly string[]} Los de una pertenencia: `position` es el orden de un grupo y `pref`, el de un miembro (`Membership`) */
export const MEMBERSHIP_SORTS = ['member', 'memberOf', 'roleName', 'position', 'pref'];
