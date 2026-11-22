// @ts-check

import { KIND_OF_ROLE } from './Conditions.js';

/**
 * An entry as a JSContact card (RFC 9553) and back: the format in which it talks to the outside (a JMAP server, and by RFC 9555 a vCard),
 * not the way it is stored. What the standard has goes in its place (`uid`, `kind`, `name`, `phones`, `emails`, `links`, `addresses`, `keywords`); what
 * it does not have goes with the prefix of whoever uses it (`vendor`, a domain of theirs: `example.com:sources`), which is how JSContact says to carry what is one's own, and whoever does not
 * understand it has to keep it.
 *
 * Nothing is lost in either direction:
 *
 * - From entry to card and back comes out the same entry. What the card cannot say (the roles when there are several, the family name of a group, the color, the
 *   sources, the free-form data and any other field) travels with the prefix.
 * - From card to entry and back comes out the same card. What the entry cannot say (a job title, a second address, the date of creation) stays stored
 *   in it as it is, in a free-form datum (`JSContact.EXTRA`), and goes back to its place. If something that is understood here is changed (a phone), what is
 *   here rules in that property and the rest keeps coming back.
 *
 * Memberships do not go in the card: they are another type. Only the members of a group, which JSContact does carry (`members`), are given and read separately.
 */
export class JSContact {
  /** The free-form datum of an entry where what a card has and the entry cannot say stays */
  static EXTRA = 'jscontact.extra';

  /** The lists of an entry, and where each one goes in the card: the property, the field of its value and the letter of its keys */
  static LISTS = /** @type {const} */ ([
    { field: 'telephone', property: 'phones', value: 'number', key: 'p' },
    { field: 'email', property: 'emails', value: 'address', key: 'e' },
    { field: 'url', property: 'links', value: 'uri', key: 'l' }
  ]);

  /** The type of a phone or an email that is a JSContact context; any other is its label (`label`) */
  static CONTEXT_OF_TYPE = /** @type {Record<string, string>} */ ({ work: 'work', home: 'private' });

  /** The parts of an address, and the kind of component of each; the street goes whole in `name`, which is not split here into street and number */
  static ADDRESS = /** @type {const} */ ([
    ['streetAddress', 'name'], ['addressLocality', 'locality'], ['postalCode', 'postcode'], ['addressRegion', 'region'], ['addressCountry', 'country']
  ]);

  /** The components of an outside address that here are the street */
  static STREET = ['name', 'number', 'building', 'apartment', 'floor', 'room', 'block', 'direction', 'landmark', 'postOfficeBox'];

  /** What of an entry can be put in the card; the rest travels together, with the prefix */
  static KNOWN = ['id', 'roles', 'name', 'familyName', 'telephone', 'email', 'url', 'address', 'lat', 'lon', 'additionalProperty', 'color', 'sources'];

  /** @type {string} */
  #vendor;

  /** @param {{vendor: string}} options `vendor`: a domain of whoever uses it, to name what is not from the standard */
  constructor({ vendor }) {
    if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(String(vendor ?? ''))) throw new Error('JSContact: vendor is a domain name');
    this.#vendor = vendor;
  }

  /** @param {string} name @returns {string} What a property that is not from the standard is called in the card */
  #own(name) {
    return `${this.#vendor}:${name}`;
  }

  /** @param {any} a @param {any} b @returns {boolean} */
  static #same(a, b) {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  }

  /** @param {number} n @returns {string} Without exponent, since a `geo:` does not admit it */
  static #plain(n) {
    return String(n).includes('e') ? n.toFixed(12).replace(/\.?0+$/, '') : String(n);
  }

  /** @param {Record<string, any>} object @returns {Record<string, any>} Without what says nothing */
  static #clean(object) {
    return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ''));
  }

  /**
   * @param {Record<string, any>} entry
   * @param {{members?: string[]}} [options] `members`: the ids of its members, if it is a group and they are wanted in the card
   * @returns {Record<string, any>} Su ficha
   */
  card(entry, { members } = {}) {
    if (!entry?.id) throw new Error('JSContact: an entry has an id');
    const card = this.#plainCard(entry, members);
    // What came in a card and the entry cannot say, back to its place: unless that property was changed here
    const extra = (entry.additionalProperty ?? []).find((/** @type {any} */ item) => item.type === JSContact.EXTRA)?.value ?? {};
    for (const [property, { was, original }] of Object.entries(extra)) {
      if (!JSContact.#same(card[property], was)) continue;
      if (original === null) delete card[property]; else card[property] = structuredClone(original);
    }
    return card;
  }

  /** The card with what the entry says, without what was stored from another card */
  #plainCard(/** @type {Record<string, any>} */ entry, /** @type {string[] | undefined} */ members) {
    const roles = entry.roles ?? [];
    const kind = roles.map((/** @type {string} */ role) => KIND_OF_ROLE[role]).find(Boolean);
    const role = Object.keys(KIND_OF_ROLE).find(name => KIND_OF_ROLE[name] === kind);
    const person = kind === 'individual';

    /** @type {Record<string, any>} */
    const card = { '@type': 'Card', version: '1.0', uid: entry.id, ...(kind && { kind }) };
    // Without `kind`, a card is a person's: what is none of that says so, even if it has no role
    if (!kind || !JSContact.#same(roles, [role])) card[this.#own('roles')] = roles;

    if (person && (entry.name || entry.familyName)) {
      card.name = { components: [['given', entry.name], ['surname', entry.familyName]].filter(([, value]) => value).map(([k, value]) => ({ kind: k, value })) };
    } else if (entry.name || entry.familyName) {
      card.name = { full: [entry.name, entry.familyName].filter(Boolean).join(' ') };
      if (entry.familyName) card[this.#own('familyName')] = entry.familyName;
    }

    for (const { field, property, value, key } of JSContact.LISTS) {
      const list = entry[field] ?? [];
      if (!list.length) continue;
      card[property] = Object.fromEntries(list.map((/** @type {any} */ item, /** @type {number} */ i) => {
        const context = JSContact.CONTEXT_OF_TYPE[item.type];
        return [`${key}${i + 1}`, {
          [value]: item.value,
          ...(context ? { contexts: { [context]: true } } : item.type ? { label: item.type } : {}),
          ...(i === 0 && list.length > 1 && { pref: 1 })   // the first one is the main one
        }];
      }));
    }

    const address = JSContact.#address(entry);
    if (address) card.addresses = { a1: address };

    const others = (entry.additionalProperty ?? []).filter((/** @type {any} */ item) => item.type !== 'keywords' && item.type !== JSContact.EXTRA);
    const keywords = (entry.additionalProperty ?? []).filter((/** @type {any} */ item) => item.type === 'keywords')
      .flatMap((/** @type {any} */ item) => String(item.value).split(',')).map((/** @type {string} */ text) => text.trim()).filter(Boolean);
    if (keywords.length) card.keywords = Object.fromEntries(keywords.map((/** @type {string} */ word) => [word, true]));
    if (others.length) card[this.#own('additionalProperty')] = structuredClone(others);

    if (entry.color?.length) card[this.#own('color')] = [...entry.color];
    if (entry.sources?.length) card[this.#own('sources')] = structuredClone(entry.sources);
    const rest = Object.fromEntries(Object.entries(entry).filter(([name]) => !JSContact.KNOWN.includes(name)));
    if (Object.keys(rest).length) card[this.#own('entry')] = structuredClone(rest);

    if (members) card.members = Object.fromEntries(members.map(id => [id, true]));
    return card;
  }

  /** @param {Record<string, any>} entry @returns {Record<string, any> | undefined} Its address and where it is, together: in JSContact the coordinates belong to an address */
  static #address(entry) {
    const parts = entry.address ?? {};
    const code = /^[A-Z]{2}$/.test(parts.addressCountry ?? '');
    const components = JSContact.ADDRESS.filter(([field]) => parts[field] && !(code && field === 'addressCountry')).map(([field, kind]) => ({ kind, value: parts[field] }));
    const located = Number.isFinite(entry.lat) && Number.isFinite(entry.lon);
    if (!components.length && !code && !located) return undefined;
    return {
      ...(components.length && { components }),
      ...(code && { countryCode: parts.addressCountry }),
      ...(located && { coordinates: `geo:${JSContact.#plain(entry.lat)},${JSContact.#plain(entry.lon)}` })
    };
  }

  /**
   * @param {Record<string, any>} card
   * @returns {string[]} The ids of its members, if it is a group that carries them
   */
  static membersOf(card) {
    return Object.keys(card?.members ?? {}).filter(id => card.members[id] === true);
  }

  /**
   * @param {Record<string, any>} card
   * @returns {Record<string, any>} Its entry. What it cannot say stays in it (`JSContact.EXTRA`) to go back to the card
   */
  entry(card) {
    if (!card?.uid) throw new Error('JSContact: a card has a uid');
    const entry = this.#plainEntry(card);

    // What does not come out the same from the entry again is stored as it is, with how it comes out of it: that way it is known later whether it was changed here
    const back = this.#plainCard(entry, undefined);
    /** @type {Record<string, {was: any, original: any}>} */
    const extra = {};
    for (const property of new Set([...Object.keys(card), ...Object.keys(back)])) {
      if (!JSContact.#same(card[property], back[property])) extra[property] = { was: back[property] ?? null, original: structuredClone(card[property] ?? null) };
    }
    if (Object.keys(extra).length) entry.additionalProperty = [...(entry.additionalProperty ?? []), { value: extra, type: JSContact.EXTRA }];
    return entry;
  }

  /** The entry with what is understood of the card */
  #plainEntry(/** @type {Record<string, any>} */ card) {
    const kind = card.kind ?? 'individual';
    const role = Object.keys(KIND_OF_ROLE).find(name => KIND_OF_ROLE[name] === kind);
    const own = (/** @type {string} */ name) => card[this.#own(name)];

    /** @type {Record<string, any>} */
    const entry = { id: card.uid, roles: own('roles') ?? (role ? [role] : []), ...JSContact.#names(card.name, kind === 'individual', own('familyName')) };

    for (const { field, property, value } of JSContact.LISTS) {
      const list = JSContact.#byPreference(card[property]).filter(item => item?.[value]).map(item => {
        const context = Object.keys(JSContact.CONTEXT_OF_TYPE).find(type => item.contexts?.[JSContact.CONTEXT_OF_TYPE[type]]);
        return JSContact.#clean({ value: item[value], type: item.label ?? context });
      });
      if (list.length) entry[field] = list;
    }

    const [address] = JSContact.#byPreference(card.addresses);
    if (address) {
      const of = (/** @type {string[]} */ kinds, /** @type {string} */ glue) => (address.components ?? [])
        .filter((/** @type {any} */ c) => kinds.includes(c.kind)).map((/** @type {any} */ c) => c.value).join(glue) || undefined;
      const parts = JSContact.#clean({
        ...Object.fromEntries(JSContact.ADDRESS.map(([field, k]) => [field, of(k === 'name' ? JSContact.STREET : [k], ' ')])),
        ...(!address.components?.length && address.full && { streetAddress: address.full }),
        ...(address.countryCode && { addressCountry: address.countryCode })
      });
      if (Object.keys(parts).length) entry.address = parts;
      const at = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(address.coordinates ?? '');
      if (at) Object.assign(entry, { lat: Number(at[1]), lon: Number(at[2]) });
    }

    const keywords = Object.keys(card.keywords ?? {}).filter(word => card.keywords[word] === true);
    const free = [...(own('additionalProperty') ?? []), ...(keywords.length ? [{ value: keywords.join(', '), type: 'keywords' }] : [])];
    if (free.length) entry.additionalProperty = structuredClone(free);

    if (own('color')?.length) entry.color = [...own('color')];
    if (own('sources')?.length) entry.sources = structuredClone(own('sources'));
    return { ...entry, ...structuredClone(own('entry') ?? {}) };
  }

  /** @param {Record<string, any> | undefined} map @returns {any[]} What is in a map of the card, the preferred first and the rest as it is */
  static #byPreference(map) {
    return Object.values(map ?? {}).map((item, i) => ({ item, i })).sort((a, b) => (a.item?.pref ?? 101) - (b.item?.pref ?? 101) || a.i - b.i).map(({ item }) => item);
  }

  /**
   * @param {{full?: string, components?: {kind: string, value: string}[]} | undefined} name
   * @param {boolean} person
   * @param {string | undefined} familyName The family name of what is not a person, which travels apart
   * @returns {{name?: string, familyName?: string}}
   */
  static #names(name, person, familyName) {
    if (!name) return {};
    const of = (/** @type {string[]} */ kinds) => (name.components ?? []).filter(c => kinds.includes(c.kind)).map(c => c.value).join(' ') || undefined;
    if (person) return JSContact.#clean({ name: of(['given', 'given2']) ?? (of(['surname', 'surname2']) ? undefined : name.full), familyName: of(['surname', 'surname2']) });

    const text = name.full ?? ((name.components ?? []).filter(c => c.kind !== 'separator').map(c => c.value).join(' ') || undefined);
    if (familyName && text === familyName) return { familyName };
    if (familyName && text?.endsWith(` ${familyName}`)) return { name: text.slice(0, -familyName.length - 1), familyName };
    return JSContact.#clean({ name: text });
  }
}
