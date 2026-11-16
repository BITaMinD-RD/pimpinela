// @ts-check

import { KIND_OF_ROLE } from './Conditions.js';

/**
 * Una entrada como una ficha de JSContact (RFC 9553) y al reves: el formato en que se entiende con lo de fuera (un servidor JMAP, y por RFC 9555 una vCard),
 * no la forma en que se guarda. Lo que el estandar tiene va en su sitio (`uid`, `kind`, `name`, `phones`, `emails`, `links`, `addresses`, `keywords`); lo que
 * no tiene va con el prefijo de quien lo usa (`vendor`, un dominio suyo: `ejemplo.com:sources`), que es como JSContact manda llevar lo propio, y quien no lo
 * entienda tiene que conservarlo.
 *
 * No se pierde nada en ninguno de los dos sentidos:
 *
 * - De entrada a ficha y vuelta sale la misma entrada. Lo que la ficha no sabe decir (los roles cuando son varios, el apellido de un equipo, el color, las
 *   fuentes, los datos libres y cualquier otro campo) viaja con el prefijo.
 * - De ficha a entrada y vuelta sale la misma ficha. Lo que la entrada no sabe decir (un cargo, una segunda direccion, la fecha de alta) se queda guardado
 *   en ella tal cual, en un dato libre (`JSContact.EXTRA`), y vuelve a su sitio. Si aqui se cambia algo de lo que si se entiende (un telefono), manda lo de
 *   aqui en esa propiedad y lo demas sigue volviendo.
 *
 * Las pertenencias no van en la ficha: son otro tipo. Solo los miembros de un grupo, que JSContact si lleva (`members`), se dan y se leen aparte.
 */
export class JSContact {
  /** El dato libre de una entrada donde se queda lo de una ficha que la entrada no sabe decir */
  static EXTRA = 'jscontact.extra';

  /** Las listas de una entrada, y donde va cada una en la ficha: la propiedad, el campo de su valor y la letra de sus claves */
  static LISTS = /** @type {const} */ ([
    { field: 'telephone', property: 'phones', value: 'number', key: 'p' },
    { field: 'email', property: 'emails', value: 'address', key: 'e' },
    { field: 'url', property: 'links', value: 'uri', key: 'l' }
  ]);

  /** El tipo de un telefono o un correo que es un contexto de JSContact; cualquier otro es su etiqueta (`label`) */
  static CONTEXT_OF_TYPE = /** @type {Record<string, string>} */ ({ work: 'work', home: 'private' });

  /** Las partes de una direccion, y la clase de componente de cada una; la calle va entera en `name`, que aqui no se parte en calle y numero */
  static ADDRESS = /** @type {const} */ ([
    ['streetAddress', 'name'], ['addressLocality', 'locality'], ['postalCode', 'postcode'], ['addressRegion', 'region'], ['addressCountry', 'country']
  ]);

  /** Los componentes de una direccion de fuera que aqui son la calle */
  static STREET = ['name', 'number', 'building', 'apartment', 'floor', 'room', 'block', 'direction', 'landmark', 'postOfficeBox'];

  /** Lo de una entrada que se sabe poner en la ficha; lo demas viaja junto, con el prefijo */
  static KNOWN = ['id', 'roles', 'name', 'familyName', 'telephone', 'email', 'url', 'address', 'lat', 'lon', 'additionalProperty', 'color', 'sources'];

  /** @type {string} */
  #vendor;

  /** @param {{vendor: string}} options `vendor`: un dominio de quien lo usa, para nombrar lo que no es del estandar */
  constructor({ vendor }) {
    if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(String(vendor ?? ''))) throw new Error('JSContact: vendor is a domain name');
    this.#vendor = vendor;
  }

  /** @param {string} name @returns {string} Como se llama en la ficha una propiedad que no es del estandar */
  #own(name) {
    return `${this.#vendor}:${name}`;
  }

  /** @param {any} a @param {any} b @returns {boolean} */
  static #same(a, b) {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  }

  /** @param {number} n @returns {string} Sin exponente, que un `geo:` no lo admite */
  static #plain(n) {
    return String(n).includes('e') ? n.toFixed(12).replace(/\.?0+$/, '') : String(n);
  }

  /** @param {Record<string, any>} object @returns {Record<string, any>} Sin lo que no dice nada */
  static #clean(object) {
    return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ''));
  }

  /**
   * @param {Record<string, any>} entry
   * @param {{members?: string[]}} [options] `members`: los ids de sus miembros, si es un grupo y se quieren en la ficha
   * @returns {Record<string, any>} Su ficha
   */
  card(entry, { members } = {}) {
    if (!entry?.id) throw new Error('JSContact: an entry has an id');
    const card = this.#plainCard(entry, members);
    // Lo que vino en una ficha y la entrada no sabe decir, a su sitio: salvo que aqui se haya cambiado esa propiedad
    const extra = (entry.additionalProperty ?? []).find((/** @type {any} */ item) => item.type === JSContact.EXTRA)?.value ?? {};
    for (const [property, { was, original }] of Object.entries(extra)) {
      if (!JSContact.#same(card[property], was)) continue;
      if (original === null) delete card[property]; else card[property] = structuredClone(original);
    }
    return card;
  }

  /** La ficha con lo que dice la entrada, sin lo guardado de otra ficha */
  #plainCard(/** @type {Record<string, any>} */ entry, /** @type {string[] | undefined} */ members) {
    const roles = entry.roles ?? [];
    const kind = roles.map((/** @type {string} */ role) => KIND_OF_ROLE[role]).find(Boolean);
    const role = Object.keys(KIND_OF_ROLE).find(name => KIND_OF_ROLE[name] === kind);
    const person = kind === 'individual';

    /** @type {Record<string, any>} */
    const card = { '@type': 'Card', version: '1.0', uid: entry.id, ...(kind && { kind }) };
    // Sin `kind`, una ficha es de una persona: lo que no es nada de eso lo dice, aunque no tenga ningun rol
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
          ...(i === 0 && list.length > 1 && { pref: 1 })   // la primera es la principal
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

  /** @param {Record<string, any>} entry @returns {Record<string, any> | undefined} Su direccion y donde esta, juntas: en JSContact las coordenadas son de una direccion */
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
   * @returns {string[]} Los ids de sus miembros, si es un grupo que los lleva
   */
  static membersOf(card) {
    return Object.keys(card?.members ?? {}).filter(id => card.members[id] === true);
  }

  /**
   * @param {Record<string, any>} card
   * @returns {Record<string, any>} Su entrada. Lo que no sabe decir se queda en ella (`JSContact.EXTRA`) para volver a la ficha
   */
  entry(card) {
    if (!card?.uid) throw new Error('JSContact: a card has a uid');
    const entry = this.#plainEntry(card);

    // Lo que no vuelve a salir igual de la entrada se guarda tal cual, con como sale de ella: asi se sabe despues si aqui se ha cambiado
    const back = this.#plainCard(entry, undefined);
    /** @type {Record<string, {was: any, original: any}>} */
    const extra = {};
    for (const property of new Set([...Object.keys(card), ...Object.keys(back)])) {
      if (!JSContact.#same(card[property], back[property])) extra[property] = { was: back[property] ?? null, original: structuredClone(card[property] ?? null) };
    }
    if (Object.keys(extra).length) entry.additionalProperty = [...(entry.additionalProperty ?? []), { value: extra, type: JSContact.EXTRA }];
    return entry;
  }

  /** La entrada con lo que se entiende de la ficha */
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

  /** @param {Record<string, any> | undefined} map @returns {any[]} Lo de un mapa de la ficha, lo preferido primero y lo demas como esta */
  static #byPreference(map) {
    return Object.values(map ?? {}).map((item, i) => ({ item, i })).sort((a, b) => (a.item?.pref ?? 101) - (b.item?.pref ?? 101) || a.i - b.i).map(({ item }) => item);
  }

  /**
   * @param {{full?: string, components?: {kind: string, value: string}[]} | undefined} name
   * @param {boolean} person
   * @param {string | undefined} familyName El apellido de lo que no es una persona, que viaja aparte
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
