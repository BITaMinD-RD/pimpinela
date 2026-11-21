
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.js';

const { VCard } = await load();

test('VCard.parse: una tarjeta 3.0 de un movil, con grupos, tipos y varios telefonos', () => {
  const [ana] = VCard.parse([
    'BEGIN:VCARD', 'VERSION:3.0', 'N:Gil;Ana;;;', 'FN:Ana Gil', 'ORG:Acme;Marketing', 'TITLE:Jefa', 'item1.TEL;type=CELL;type=pref:+34 600 000 000',
    'TEL;TYPE=WORK:900000000', 'EMAIL;type=INTERNET:ana@acme.example', 'ADR;type=HOME:;;c/ del Riu\\, 4;Robledo;Cataluña;08999;ES', 'NOTE:Una linea\\nOtra', 'UID:abc', 'END:VCARD', ''
  ].join('\r\n'));
  assert.deepEqual(ana, {
    tel: [{ value: '+34 600 000 000', type: 'cell' }, { value: '900000000', type: 'work' }], email: [{ value: 'ana@acme.example' }], url: [], n: { family: 'Gil', given: 'Ana' }, fn: 'Ana Gil', org: ['Acme', 'Marketing'], title: 'Jefa',
    adr: { street: 'c/ del Riu, 4', locality: 'Robledo', region: 'Cataluña', postalCode: '08999', country: 'ES' }, note: 'Una linea\nOtra', uid: 'abc'
  });
});

test('VCard.parse: 4.0 y 2.1, lineas partidas, quoted-printable, varias tarjetas y lo que no conoce se salta', () => {
  const cards = VCard.parse([
    '\uFEFFBEGIN:VCARD', 'VERSION:4.0', 'FN:Un nombre muy', '  largo', 'KIND:org', 'X-RARO:algo', 'PHOTO:data:image/png;base64,AAAA', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:2.1', 'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Jos=C3=A9 Mu=', '=C3=B1oz', 'END:VCARD', 'esto no es nada'
  ].join('\n'));
  assert.deepEqual(cards.map(c => [c.fn, c.kind]), [['Un nombre muy largo', 'org'], ['José Muñoz', undefined]]);
});

test('VCard.file: escribe 3.0, escapa, parte las lineas largas y lo que escribe se vuelve a leer igual', () => {
  const ana = { fn: 'Ana; Gil, la de siempre', n: { family: 'Gil', given: 'Ana' }, org: ['Acme'], title: 'Jefa', tel: [{ value: '+34 600', type: 'cell' }], email: [{ value: 'ana@acme.example' }], url: [{ value: 'https://acme.example' }],
    adr: { street: 'c/ del Riu, 4', locality: 'Robledo', region: '', postalCode: '08999', country: 'ES' }, note: 'ñ'.repeat(80), uid: 'a', kind: 'org' };
  const text = VCard.file([ana]);
  assert.ok(text.startsWith('BEGIN:VCARD\r\nVERSION:3.0\r\n'));
  assert.ok(text.endsWith('END:VCARD\r\n'));
  assert.ok(text.split('\r\n').every(line => [...line].length <= 76), 'las lineas largas van partidas');
  assert.deepEqual(VCard.parse(text)[0], ana);
});

test('VCard.parse: una tarjeta que no se entiende no se lleva por delante a las demas, y los parametros sueltos de 2.1 valen', () => {
  const cards = VCard.parse(['BEGIN:VCARD', 'VERSION:2.1', 'FN:Ana', 'TEL;CELL;PREF:600', 'esto no es nada', 'END:VCARD',
    'BEGIN:VCARD', 'VERSION:3.0', 'FN:Rota', 'TEL;=:1', 'END:VCARD', 'BEGIN:VCARD', 'VERSION:3.0', 'FN:Luis', 'END:VCARD'].join('\r\n'));
  assert.deepEqual(cards.map(c => c.fn).filter(n => n !== 'Rota'), ['Ana', 'Luis']);
  assert.deepEqual(cards[0].tel, [{ value: '600', type: 'cell' }]);
});
