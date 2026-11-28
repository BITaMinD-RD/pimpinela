// @ts-check

import { OrganizationsEntry } from 'pimpinela-contacts/contacts/OrganizationsEntry.js';
/** @import { VCard } from './VCard.js' */

/**
 * The bridge between the contacts core (`contacts/`) and `VCard`: an entry as a card, and a card as what its editor takes. It works on
 * the json of the masters, like the editors. Neither library knows about the other.
 */
export class EntryVCard {
  /**
   * @param {OrganizationsEntry.Address} [address]
   * @returns {VCard.Card['adr']}
   */
  static #adr(address) {
    if (!address) return undefined;
    return {
      street: address.streetAddress ?? '', locality: address.addressLocality ?? '', region: address.addressRegion ?? '',
      postalCode: address.postalCode ?? '', country: address.addressCountry ?? ''
    };
  }

  /**
   * @param {{value: string, type?: string}[]} [items]
   * @param {Record<string, string>} [types] The words of the application for the types of a card: `{cell: 'mobile'}`
   * @returns {VCard.Item[]} With the types the way a card says them
   */
  static #out(items = [], types = {}) {
    const back = Object.fromEntries(Object.entries(types).map(([card, ours]) => [ours, card]));
    return items.map(({ value, type }) => ({ value, ...(type && { type: back[type] ?? type }) }));
  }

  /**
   * @param {VCard.Item[]} [items]
   * @param {Record<string, string>} [types]
   * @returns {{value: string, type?: string}[]} With the types in the words of the application
   */
  static #in(items = [], types = {}) {
    return items.map(({ value, type }) => ({ value, ...(type && { type: types[type] ?? type }) }));
  }

  /**
   * @param {Record<string, any>} entry An entry, whoever it is: telephones, emails and webs are lists
   * @param {{organization?: string, roleName?: string, types?: Record<string, string>}} [extra] Where it belongs, by name, and the words of
   *   the application for the types of a card (`{cell: 'mobile'}`); without them, the types go as they are
   * @returns {VCard.Card}
   */
  static card(entry, { organization, roleName, types } = {}) {
    const company = !entry.roles?.includes('person');
    const name = OrganizationsEntry.fullName(entry);
    const free = entry.additionalProperty ?? [];
    return {
      fn: name, n: company ? { family: name, given: '' } : { family: entry.familyName ?? '', given: entry.name ?? '' },
      org: company ? [name] : organization ? [organization] : [], title: roleName,
      tel: EntryVCard.#out(entry.telephone, types), email: EntryVCard.#out(entry.email, types), url: EntryVCard.#out(entry.url, types),
      adr: EntryVCard.#adr(entry.address), note: entry.notes, uid: entry.id, ...(company && { kind: 'org' }),
      categories: OrganizationsEntry.keywordsOf(entry), extra: free.filter(item => item.type !== 'keywords' && !OrganizationsEntry.isExtension(item))
    };
  }

  /**
   * @param {VCard.Card} card
   * @returns {boolean} If the card is of an organization and not of someone in it
   */
  static isOrganization(card) {
    return card.kind === 'org' || Boolean(card.org?.length && (!card.fn || card.fn === card.org[0]));
  }

  /**
   * Its name, however it says it. `N` goes first, because it is the only one with the name alone: some address books put the company in `FN` as well, like
   * `Tomates SA Ana Gil`, `Ana Gil (Tomates SA)` or `Ana Gil, Tomates SA`.
   *
   * @param {VCard.Card} card
   * @returns {string}
   */
  static nameOf(card) {
    const full = [card.n?.given, card.n?.family].filter(Boolean).join(' ');
    if (full) return full;
    return EntryVCard.#withoutCompany(card.fn ?? '', card.org?.[0]) || card.org?.[0] || card.email?.[0]?.value || card.tel?.[0]?.value || '';
  }

  /**
   * @param {string} name
   * @param {string | undefined} company
   * @returns {string} The name without the company around it; if it is nothing but the company, as it is
   */
  static #withoutCompany(name, company) {
    if (!company || name.toLowerCase() === company.toLowerCase()) return name;
    const lower = name.toLowerCase(), own = company.toLowerCase();
    const tidy = (/** @type {string} */ text) => text.replace(/^[\s,;:·–-]+|[\s,;:·–-]+$/g, '').replace(/^\((.*)\)$/, '$1').trim();
    if (lower.startsWith(own)) return tidy(name.slice(company.length));
    if (lower.endsWith(`(${own})`)) return tidy(name.slice(0, -company.length - 2));
    if (lower.endsWith(own)) return tidy(name.slice(0, -company.length));
    return name;
  }

  /**
   * @param {VCard.Card} card
   * @param {{provider?: string, types?: Record<string, string>}} [options] What to call the source of the card, and the words of the
   *   application for its types, like in `card`
   * @returns {Record<string, any>} What `EntryEditor` takes to create it
   */
  static valuesOf(card, { provider = 'vcard', types } = {}) {
    const adr = card.adr;
    const split = !EntryVCard.isOrganization(card) && (card.n?.given || card.n?.family);
    return {
      name: split ? card.n?.given : EntryVCard.nameOf(card), ...(split && { familyName: card.n?.family }),
      telephone: EntryVCard.#in(card.tel, types), email: EntryVCard.#in(card.email, types), url: EntryVCard.#in(card.url, types), notes: card.note,
      additionalProperty: [...(card.categories?.length ? [{ value: card.categories.join(', '), type: 'keywords' }] : []), ...(card.extra ?? [])],
      ...(adr && { address: { streetAddress: adr.street, addressLocality: adr.locality, addressRegion: adr.region, postalCode: adr.postalCode, addressCountry: adr.country } }),
      ...(card.uid && { source: { provider, ref: card.uid } })
    };
  }
}
