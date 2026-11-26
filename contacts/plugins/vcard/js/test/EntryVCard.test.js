
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { VCard } from '../VCard.js';
import { EntryVCard } from '../EntryVCard.js';

test('EntryVCard: a person comes out as a card and comes back the same, with its lists and their types', () => {
  const ana = { id: 'p1', roles: ['person'], name: 'Ana', familyName: 'Gil Roca', notes: 'Hola',
    telephone: [{ value: '+34 600', type: 'cell' }, { value: '900', type: 'work' }], email: [{ value: 'ana@acme.example' }], url: [{ value: 'https://ana.example' }],
    address: { streetAddress: 'c/ del Riu, 4', addressLocality: 'Robledo', postalCode: '08999', addressCountry: 'ES' } };
  const [card] = VCard.parse(VCard.file([EntryVCard.card(ana, { organization: 'Acme', roleName: 'Jefa' })]));
  assert.deepEqual([card.n, card.org, card.title], [{ family: 'Gil Roca', given: 'Ana' }, ['Acme'], 'Jefa']);
  assert.equal(EntryVCard.isOrganization(card), false);
  const values = EntryVCard.valuesOf(card);
  assert.deepEqual([values.name, values.familyName, values.telephone, values.email, values.url, values.notes, values.source],
    ['Ana', 'Gil Roca', ana.telephone, ana.email, ana.url, 'Hola', { provider: 'vcard', ref: 'p1' }]);
  assert.deepEqual(values.address, { streetAddress: 'c/ del Riu, 4', addressLocality: 'Robledo', addressRegion: '', postalCode: '08999', addressCountry: 'ES' });
});

test('EntryVCard: the types of a card can go in the words of the application, both ways, and the ones it does not name go as they are', () => {
  const types = { cell: 'mobile', work: 'office' };
  const ana = { id: 'p1', roles: ['person'], name: 'Ana', telephone: [{ value: '600', type: 'mobile' }, { value: '900', type: 'office' }, { value: '700', type: 'fax' }] };
  const out = EntryVCard.card(ana, { types });
  assert.deepEqual(out.tel, [{ value: '600', type: 'cell' }, { value: '900', type: 'work' }, { value: '700', type: 'fax' }]);
  const [card] = VCard.parse(VCard.file([out]));
  assert.deepEqual(EntryVCard.valuesOf(card, { types }).telephone, ana.telephone);
  assert.deepEqual(EntryVCard.valuesOf(card).telephone.map(item => item.type), ['cell', 'work', 'fax'], 'without words, the card ones');
  assert.deepEqual(EntryVCard.valuesOf(card, { provider: 'phone' }).source, { provider: 'phone', ref: 'p1' });
});

test('EntryVCard: an organization is recognized by its type or because it is named like its ORG; the name comes from wherever it is', () => {
  const [card] = VCard.parse(VCard.file([EntryVCard.card({ id: 'c1', roles: ['organization'], name: 'Acme' })]));
  assert.equal(EntryVCard.isOrganization(card), true);
  assert.equal(EntryVCard.valuesOf(card).name, 'Acme');
  assert.equal(EntryVCard.isOrganization({ fn: 'Acme', org: ['Acme'] }), true);
  assert.equal(EntryVCard.isOrganization({ fn: 'Ana', org: ['Acme'] }), false);
  assert.equal(EntryVCard.nameOf({ n: { family: 'Gil', given: 'Ana' } }), 'Ana Gil');
  assert.equal(EntryVCard.nameOf({ tel: [{ value: '600' }] }), '600');
});

test('EntryVCard: the name without the company, however the address book writes it', () => {
  assert.equal(EntryVCard.nameOf({ fn: 'Tomates SA Ana Gil', n: { family: 'Gil', given: 'Ana' }, org: ['Tomates SA'] }), 'Ana Gil', 'N manda');
  for (const fn of ['Tomates SA Ana Gil', 'Tomates SA - Ana Gil', 'Ana Gil (Tomates SA)', 'Ana Gil, Tomates SA', 'Ana Gil Tomates SA', 'TOMATES SA Ana Gil']) {
    assert.equal(EntryVCard.nameOf({ fn, org: ['Tomates SA'] }), 'Ana Gil', fn);
  }
  assert.equal(EntryVCard.nameOf({ fn: 'Ana Gil', org: ['Tomates SA'] }), 'Ana Gil');
  assert.equal(EntryVCard.nameOf({ fn: 'Tomates SA', org: ['Tomates SA'] }), 'Tomates SA', 'la propia empresa no se queda sin nombre');
  assert.equal(EntryVCard.isOrganization({ fn: 'Tomates SA Ana Gil', org: ['Tomates SA'] }), false);
});

test('EntryVCard: tags go in CATEGORIES and free-form fields in X-FIELD, repeated if needed, and come back the same', () => {
  const ana = { id: 'p1', roles: ['person'], name: 'Ana', additionalProperty: [{ value: 'familia, amiga', type: 'keywords' }, { value: 'guitarra', type: 'instrumento' }, { value: 'voz', type: 'instrumento' }] };
  const [card] = VCard.parse(VCard.file([EntryVCard.card(ana)]));
  assert.deepEqual(card.categories, ['familia', 'amiga']);
  assert.deepEqual(EntryVCard.valuesOf(card).additionalProperty, [
    { value: 'familia, amiga', type: 'keywords' }, { value: 'guitarra', type: 'instrumento' }, { value: 'voz', type: 'instrumento' }]);
});

test('EntryVCard: what an application stores in the entry does not come out in the card', () => {
  const texto = VCard.file([EntryVCard.card({ id: 'p', roles: ['person'], name: 'Ana', additionalProperty: [{ value: '30', type: 'calendar.before' }, { value: 'rojo', type: 'camiseta' }] })]);
  assert.doesNotMatch(texto, /calendar/);
  assert.match(texto, /rojo/);
});

test('EntryVCard: the account of a user (userName, active) is not exported: a card goes to other people', () => {
  const user = { id: 'u1', roles: ['person', 'user'], name: 'Ana', userName: 'ana.gil', active: false };
  const text = VCard.file([EntryVCard.card(user)]);
  assert.equal(/ana\.gil|userName|active/i.test(text), false);
  assert.equal(JSON.stringify(EntryVCard.card(user)).includes('ana.gil'), false);
});
