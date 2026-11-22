// @ts-check

import ICAL from 'ical.js';

/**
 * vCard files, read and written, for what a contacts list uses: plain cards, that know nothing about who they are for. What is hard of the format
 * is done by ical.js (the `ical.js` package, imported as `ICAL`), which reads 3.0 and 4.0. This adds what phones really give and it does not take: a file where one bad
 * card does not lose the others, a byte order mark, and 2.1, with its bare parameters and quoted-printable.
 *
 * It writes 3.0, the one every address book imports (RFC 6350 is 4.0, but not everybody reads it yet).
 *
 *   VCard.parse(text);                         // [{ fn: 'Ana Gil', n: {family: 'Gil', given: 'Ana'}, tel: [{value: '+34...', type: 'cell'}], ... }]
 *   VCard.file([{ fn: 'Ana Gil', uid: 'a' }]);  // the text of a .vcf
 */
export class VCard {
  /**
   * @param {string} value Quoted-printable, as vCard 2.1 writes what is not ascii
   * @returns {string} In vCard text: the line breaks it had, escaped
   */
  static #quotedPrintable(value) {
    const bytes = [];
    for (let i = 0; i < value.length; i++) {
      if (value[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(value.slice(i + 1, i + 3))) { bytes.push(parseInt(value.slice(i + 1, i + 3), 16)); i += 2; }
      else bytes.push(...new TextEncoder().encode(value[i]));
    }
    return new TextDecoder().decode(new Uint8Array(bytes)).replace(/\r?\n/g, '\\n');
  }

  /**
   * @param {string} line A logical line
   * @returns {string | null} What ical.js takes; `null`, a line that says nothing
   */
  static #cleanLine(line) {
    const colon = line.indexOf(':');
    if (colon < 0) return null;
    const [name, ...params] = line.slice(0, colon).split(';');
    const quoted = params.some(p => /^(ENCODING=)?QUOTED-PRINTABLE$/i.test(p));
    const kept = params.filter(p => !/^(ENCODING=)?QUOTED-PRINTABLE$/i.test(p) && !/^CHARSET=/i.test(p)).map(p => (p.includes('=') ? p : `TYPE=${p}`));
    const value = line.slice(colon + 1);
    return `${[name, ...kept].join(';')}:${quoted ? VCard.#quotedPrintable(value) : value}`;
  }

  /**
   * @param {string} text
   * @returns {string[][]} The logical lines of each card, without what goes outside of them
   */
  static #blocks(text) {
    /** @type {string[]} */
    const lines = [];
    for (const line of text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')) {
      const previous = lines.at(-1);
      if (previous !== undefined && /^[ \t]/.test(line)) lines[lines.length - 1] = previous + line.slice(1);
      else if (previous?.endsWith('=') && /QUOTED-PRINTABLE/i.test(previous.split(':')[0])) lines[lines.length - 1] = previous.slice(0, -1) + line;
      else lines.push(line);
    }

    /** @type {string[][]} */
    const blocks = [];
    /** @type {string[] | null} */
    let block = null;
    for (const line of lines) {
      if (/^BEGIN:VCARD\s*$/i.test(line)) block = [];
      else if (/^END:VCARD\s*$/i.test(line)) { if (block) blocks.push(block); block = null; }
      else block?.push(line);
    }
    return blocks;
  }

  /**
   * @param {any} component A vCard, as `ICAL.Component`
   * @returns {VCard.Card}
   */
  static #card(component) {
    const first = (/** @type {string} */ name) => component.getFirstProperty(name)?.getFirstValue() ?? undefined;
    const all = (/** @type {string} */ name) => component.getAllProperties(name).map((/** @type {any} */ p) => {
      const type = [p.getParameter('type') ?? []].flat().map(t => String(t).toLowerCase()).find(t => !['pref', 'internet', 'voice'].includes(t));
      return { value: p.getFirstValue(), ...(type && { type }) };
    }).filter((/** @type {{value: any}} */ item) => item.value);
    const n = first('n'), adr = first('adr');
    const org = first('org');
    const fields = {
      tel: all('tel'), email: all('email'), url: all('url'), fn: first('fn'),
      n: n && { family: n[0] ?? '', given: n[1] ?? '' },
      org: org && [org].flat().filter(Boolean), title: first('title'), note: first('note'), uid: first('uid'),
      kind: (first('kind') ?? first('x-kind'))?.toLowerCase(),
      adr: adr && { street: adr[2] ?? '', locality: adr[3] ?? '', region: adr[4] ?? '', postalCode: adr[5] ?? '', country: adr[6] ?? '' },
      categories: component.getAllProperties('categories').flatMap((/** @type {any} */ p) => p.getValues()).filter(Boolean),
      extra: component.getAllProperties('x-field').map((/** @type {any} */ p) => ({ value: p.getFirstValue(), type: p.getParameter('x-name') }))
    };
    const known = (/** @type {string} */ key, /** @type {any} */ value) => value !== undefined && !(['categories', 'extra'].includes(key) && !value.length);
    return /** @type {VCard.Card} */ (Object.fromEntries(Object.entries(fields).filter(([key, value]) => known(key, value))));
  }

  /**
   * @param {string} text The content of a .vcf
   * @returns {VCard.Card[]} Its cards; a card or a line it does not understand is skipped
   */
  static parse(text) {
    return VCard.#blocks(text).flatMap(block => {
      const lines = block.map(VCard.#cleanLine).filter(line => line !== null);
      // This is what reads 2.1: for ical.js it is already like a 3.0
      const body = lines.map(line => line.replace(/^VERSION:2\.1\s*$/i, 'VERSION:3.0'));
      try {
        return [VCard.#card(new ICAL.Component(ICAL.parse(['BEGIN:VCARD', ...body, 'END:VCARD', ''].join('\r\n'))))];
      } catch {
        return [];
      }
    });
  }

  /** @param {VCard.Item} item @returns {Record<string, string>} */
  static #params({ type }) {
    return type ? { type } : {};
  }

  /**
   * @param {VCard.Card} card
   * @returns {string} The card, as text
   */
  static card(card) {
    const text = (/** @type {string} */ name, /** @type {any} */ value) => [name, {}, 'text', value];
    const adr = card.adr;
    return ICAL.stringify(['vcard', [
      text('version', '3.0'), text('fn', card.fn ?? ''),
      ...(card.n ? [text('n', [card.n.family, card.n.given, '', '', ''])] : []),
      ...(card.org?.length ? [text('org', card.org)] : []),
      ...(card.title ? [text('title', card.title)] : []),
      ...(card.tel ?? []).map(t => ['tel', VCard.#params(t), 'phone-number', t.value]),
      ...(card.email ?? []).map(m => ['email', VCard.#params(m), 'text', m.value]),
      ...(card.url ?? []).map(u => ['url', VCard.#params(u), 'uri', u.value]),
      ...(adr ? [text('adr', ['', '', adr.street, adr.locality, adr.region, adr.postalCode, adr.country])] : []),
      ...(card.note ? [text('note', card.note)] : []),
      ...(card.uid ? [text('uid', card.uid)] : []),
      ...(card.kind ? [text('x-kind', card.kind)] : []),
      ...(card.categories?.length ? [['categories', {}, 'text', ...card.categories]] : []),
      ...(card.extra ?? []).map(e => ['x-field', { 'x-name': e.type }, 'text', e.value])
    ], []]);
  }

  /**
   * @param {VCard.Card[]} cards
   * @returns {string} The text of a .vcf
   */
  static file(cards) {
    return cards.map(VCard.card).join('');
  }
}

/**
 * @typedef {object} VCard.Item One of several values of a card
 * @property {string} value
 * @property {string} [type] `cell`, `work`...
 */

/**
 * @typedef {object} VCard.Card
 * @property {string} [fn] The name as it is shown
 * @property {{family: string, given: string}} [n]
 * @property {string[]} [org] The organization and, after it, its units
 * @property {string} [title]
 * @property {VCard.Item[]} [tel]
 * @property {VCard.Item[]} [email]
 * @property {VCard.Item[]} [url]
 * @property {{street: string, locality: string, region: string, postalCode: string, country: string}} [adr]
 * @property {string} [note]
 * @property {string} [uid]
 * @property {string} [kind] `org` for an organization
 * @property {string[]} [categories] Its tags
 * @property {VCard.Item[]} [extra] Free fields, which vCard does not have: `X-FIELD`, with the name of the field in `type`
 */
