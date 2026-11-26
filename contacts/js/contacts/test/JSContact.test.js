import test from 'node:test';
import assert from 'node:assert/strict';
import { JSContact } from '../JSContact.js';

const codec = new JSContact({ vendor: 'example.com' });

const ANA = {
  id: 'ana', roles: ['person'], name: 'Ana', familyName: 'Peña',
  telephone: [{ value: '600 111 222', type: 'work' }, { value: '93 111 22 33', type: 'home' }, { value: '700', type: 'guardia' }, { value: '800' }],
  email: [{ value: 'ana@example.org' }],
  url: [{ value: 'https://example.org/ana', type: 'blog' }],
  address: { streetAddress: 'Camí 1, 3r', addressLocality: 'Riverton', postalCode: '08201', addressRegion: 'Northshire', addressCountry: 'ES' },
  lat: 41.5, lon: 2.1,
  additionalProperty: [{ value: true, type: 'contacts.pinned' }, { value: '45', type: 'talla' }, { value: 'Cliente, Vip', type: 'keywords' }],
  color: ['#c62828', '#1565c0'],
  sources: [{ provider: 'odoo', ref: '373', name: 'ANA PEÑA' }, { provider: 'survey' }]
};

test('card: what the standard has goes in its place, and the rest with the prefix of whoever uses it', () => {
  assert.deepEqual(codec.card(ANA), {
    '@type': 'Card', version: '1.0', uid: 'ana', kind: 'individual',
    name: { components: [{ kind: 'given', value: 'Ana' }, { kind: 'surname', value: 'Peña' }] },
    phones: {
      p1: { number: '600 111 222', contexts: { work: true }, pref: 1 }, p2: { number: '93 111 22 33', contexts: { private: true } },
      p3: { number: '700', label: 'guardia' }, p4: { number: '800' }
    },
    emails: { e1: { address: 'ana@example.org' } },
    links: { l1: { uri: 'https://example.org/ana', label: 'blog' } },
    addresses: { a1: {
      components: [{ kind: 'name', value: 'Camí 1, 3r' }, { kind: 'locality', value: 'Riverton' }, { kind: 'postcode', value: '08201' }, { kind: 'region', value: 'Northshire' }],
      countryCode: 'ES', coordinates: 'geo:41.5,2.1'
    } },
    keywords: { Cliente: true, Vip: true },
    'example.com:additionalProperty': [{ value: true, type: 'contacts.pinned' }, { value: '45', type: 'talla' }],
    'example.com:color': ['#c62828', '#1565c0'],
    'example.com:sources': [{ provider: 'odoo', ref: '373', name: 'ANA PEÑA' }, { provider: 'survey' }]
  });
});

test('card: a company is an org, a team a group whose family name travels apart, a site a location; several roles and no role are said', () => {
  assert.deepEqual(codec.card({ id: 'acme', roles: ['organization'], name: 'Cabin Ltd' }), { '@type': 'Card', version: '1.0', uid: 'acme', kind: 'org', name: { full: 'Cabin Ltd' } });
  assert.deepEqual(codec.card({ id: 'accounts', roles: ['team'], name: 'Accounts', familyName: 'C' }, { members: ['ana', 'luis'] }), {
    '@type': 'Card', version: '1.0', uid: 'accounts', kind: 'group', name: { full: 'Accounts C' }, 'example.com:familyName': 'C', members: { ana: true, luis: true }
  });
  assert.deepEqual(codec.card({ id: 'depot', roles: ['site'], lat: -0.0000001, lon: 2 }).addresses, { a1: { coordinates: 'geo:-0.0000001,2' } });
  assert.deepEqual(codec.card({ id: 'x', roles: ['site', 'person'], name: 'Bar Ana' }), {
    '@type': 'Card', version: '1.0', uid: 'x', kind: 'location', name: { full: 'Bar Ana' }, 'example.com:roles': ['site', 'person']
  });
  assert.deepEqual(codec.card({ id: 'y', roles: ['referee'] }), { '@type': 'Card', version: '1.0', uid: 'y', 'example.com:roles': ['referee'] });
  assert.deepEqual(JSContact.membersOf({ members: { ana: true, luis: true } }), ['ana', 'luis']);
});

test('from an entry to a card and back: the same entry, with whatever it carries', () => {
  for (const entry of [
    ANA,
    { id: 'acme', roles: ['organization'], name: 'Cabin Ltd', address: { addressCountry: 'España' } },
    { id: 'accounts', roles: ['team'], name: 'Accounts', familyName: 'C' },
    { id: 'sin-nombre', roles: ['team'], familyName: 'B', duration: 60 },
    { id: 'depot', roles: ['site'], name: 'Depot', lat: 41.5, lon: -2.1, siteIds: ['a'], anything: { deep: [1, 2] } },
    { id: 'x', roles: ['site', 'person'], name: 'Bar', familyName: 'Ana' },
    { id: 'y', roles: ['referee'], name: 'Árbitro' },
    { id: 'z', roles: [] },
    { id: 'luis', roles: ['person'], familyName: 'Solo Apellido' },
    { id: 'u1', roles: ['person', 'user'], name: 'Ana', userName: 'ana.gil', active: false },
    { id: 'u2', roles: ['person', 'user'], name: 'Bea', userName: 'Bea' }
  ]) {
    const card = codec.card(entry);
    assert.deepEqual(codec.entry(JSON.parse(JSON.stringify(card))), entry, entry.id);
  }
});

const FOREIGN = {
  '@type': 'Card', version: '1.0', uid: 'urn:uuid:03a0e51f-d1aa-4385-8a53-e29025acd8af', created: '2024-05-01T10:00:00Z', updated: '2026-01-02T03:04:05Z',
  name: { components: [{ kind: 'title', value: 'Dr.' }, { kind: 'given', value: 'John' }, { kind: 'given2', value: 'Q.' }, { kind: 'surname', value: 'Public' }], isOrdered: true },
  nicknames: { k1: { name: 'Johnny' } },
  organizations: { o1: { name: 'ABC, Inc.', units: [{ name: 'Sales' }] } },
  titles: { t1: { name: 'Research Scientist', kind: 'role', organizationId: 'o1' } },
  emails: { e2: { address: 'home@example.net', contexts: { private: true } }, e1: { address: 'jqpublic@xyz.example.com', contexts: { work: true }, pref: 1 } },
  phones: { tel0: { number: 'tel:+1-555-555-5555;ext=5555', features: { voice: true }, contexts: { work: true } } },
  addresses: {
    k23: { components: [{ kind: 'number', value: '54321' }, { kind: 'separator', value: ' ' }, { kind: 'name', value: 'Oak St' }, { kind: 'locality', value: 'Reston' },
      { kind: 'region', value: 'VA' }, { kind: 'postcode', value: '20190' }, { kind: 'country', value: 'USA' }], countryCode: 'US', coordinates: 'geo:38.9,-77.3', contexts: { work: true } },
    k24: { full: 'PO Box 1, Nowhere', contexts: { private: true } }
  },
  keywords: { internet: true },
  notes: { n1: { note: 'Open office hours are 1600 to 1715 EST, Mon-Fri' } },
  'other.example:crmId': 42
};

test('entry: of a card from outside it takes what it understands, the preferred first', () => {
  const entry = codec.entry(FOREIGN);
  const { additionalProperty, ...plain } = entry;
  assert.deepEqual(plain, {
    id: FOREIGN.uid, roles: ['person'], name: 'John Q.', familyName: 'Public',
    telephone: [{ value: 'tel:+1-555-555-5555;ext=5555', type: 'work' }],
    email: [{ value: 'jqpublic@xyz.example.com', type: 'work' }, { value: 'home@example.net', type: 'home' }],
    address: { streetAddress: '54321 Oak St', addressLocality: 'Reston', postalCode: '20190', addressRegion: 'VA', addressCountry: 'US' },
    lat: 38.9, lon: -77.3
  });
  assert.deepEqual(additionalProperty[0], { value: 'internet', type: 'keywords' });
  assert.deepEqual(Object.keys(additionalProperty[1].value).sort(),
    ['addresses', 'created', 'emails', 'kind', 'name', 'nicknames', 'notes', 'organizations', 'other.example:crmId', 'phones', 'titles', 'updated']);
});

test('from a card to an entry and back: the same card, with what the entry cannot say', () => {
  const entry = JSON.parse(JSON.stringify(codec.entry(FOREIGN)));
  assert.deepEqual(codec.card(entry), FOREIGN);
  // and once more through the entry
  assert.deepEqual(codec.card(codec.entry(codec.card(entry))), FOREIGN);

  for (const card of [
    { '@type': 'Card', version: '1.0', uid: 'd', kind: 'device', name: { full: 'Printer' } },
    { '@type': 'Card', version: '1.0', uid: 'g', kind: 'group', name: { full: 'The Doe family' }, members: { 'urn:uuid:1': true, 'urn:uuid:2': true } },
    { '@type': 'Card', version: '1.0', uid: 'o', kind: 'org', name: { components: [{ kind: 'given', value: 'Odd' }] }, addresses: { a: { timeZone: 'Europe/Madrid' } } },
    { '@type': 'Card', version: '1.0', uid: 'p', links: { x: { uri: 'https://a.example', kind: 'contact', pref: 2 }, y: { uri: 'https://b.example', pref: 1 } } }
  ]) assert.deepEqual(codec.card(codec.entry(card)), card, card.uid);
});

test('a card from outside changed here: what was changed is what the entry says now, and the rest still goes back', () => {
  const entry = codec.entry(FOREIGN);
  entry.telephone = [{ value: '+34 600 000 000', type: 'work' }];
  entry.familyName = 'Público';
  const card = codec.card(entry);
  assert.deepEqual(card.phones, { p1: { number: '+34 600 000 000', contexts: { work: true } } });
  assert.deepEqual(card.name, { components: [{ kind: 'given', value: 'John Q.' }, { kind: 'surname', value: 'Público' }] });
  for (const property of ['emails', 'addresses', 'organizations', 'titles', 'notes', 'created', 'other.example:crmId']) assert.deepEqual(card[property], FOREIGN[property], property);
  assert.equal(card.kind, undefined, 'it had no kind and still has none');
});

test('what cannot be translated is said', () => {
  assert.throws(() => new JSContact({ vendor: 'nodomain' }), /domain/);
  assert.throws(() => new JSContact({}), /domain/);
  assert.throws(() => codec.card({ name: 'x' }), /id/);
  assert.throws(() => codec.entry({ name: { full: 'x' } }), /uid/);
});

test('a user: JSContact has no property for the account of this system, so userName and active travel with the prefix', () => {
  const card = codec.card({ id: 'u1', roles: ['person', 'user'], name: 'Ana', userName: 'ana.gil', active: false });
  assert.deepEqual(card['example.com:entry'], { userName: 'ana.gil', active: false });
  assert.equal(card.onlineServices, undefined, 'onlineServices is for accounts in other services');
});
