
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.js';

const { MasterEditorView } = await load();

const relations = {
  following: new Set(['mine']),
  related: new Set(['mine', 'rival']),
  competitions: [
    { value: 'liga', label: 'Liga', ids: new Set(['mine', 'rival', 'other']) },
    { value: 'copa', label: 'Copa', ids: new Set(['cup']) }
  ]
};

test('MasterEditorView.matches: sin filtros pasa todo; los que sigues, los que sigues y sus rivales, y una competicion', () => {
  assert.equal(MasterEditorView.matches(['nobody'], {}, relations), true);

  assert.deepEqual(['mine', 'rival', 'other'].map(id => MasterEditorView.matches([id], { view: 'following' }, relations)), [true, false, false]);
  assert.deepEqual(['mine', 'rival', 'other'].map(id => MasterEditorView.matches([id], { view: 'related' }, relations)), [true, true, false]);
  assert.deepEqual(['mine', 'other', 'cup'].map(id => MasterEditorView.matches([id], { competition: 'liga' }, relations)), [true, true, false]);

  // Together: the ones you follow within a competition
  assert.equal(MasterEditorView.matches(['rival'], { view: 'related', competition: 'liga' }, relations), true);
  assert.equal(MasterEditorView.matches(['rival'], { view: 'related', competition: 'copa' }, relations), false);
  // A competition that no longer exists lets nothing through
  assert.equal(MasterEditorView.matches(['mine'], { competition: 'borrada' }, relations), false);
});

test('MasterEditorView.matches: un club pasa si le vale alguno de sus equipos, y sin equipos solo con los filtros vacios', () => {
  assert.equal(MasterEditorView.matches(['other', 'mine'], { view: 'following' }, relations), true, 'uno de sus equipos lo sigues');
  assert.equal(MasterEditorView.matches(['other', 'cup'], { view: 'following' }, relations), false);
  assert.equal(MasterEditorView.matches([], { view: 'following' }, relations), false, 'un club sin equipos no es de los que sigues');
  assert.equal(MasterEditorView.matches([], {}, relations), true);
});

test('MasterEditorView.valueOf: el valor de un campo sale de su valueFrom o de la entrada, y nunca del valueOf que todo objeto trae heredado', () => {
  const entry = { name: 'Club', notes: 'una nota', n: 0 };
  assert.equal(MasterEditorView.valueOf({ key: 'name' }, entry, {}), 'Club');
  assert.equal(MasterEditorView.valueOf({ key: 'n' }, entry, {}), 0, 'un cero es un valor');
  assert.equal(MasterEditorView.valueOf({ key: 'falta' }, entry, {}), undefined);
  assert.equal(MasterEditorView.valueOf({ key: 'name' }, null, {}), undefined, 'una entrada nueva');
  assert.equal(MasterEditorView.valueOf({ key: 'x', valueFrom: (e, c) => `${e.name}-${c.extra}` }, entry, { extra: 1 }), 'Club-1');
  // The case that showed up as [object Object]: a field without valueFrom cannot return itself
  const campo = { key: 'notes' };
  assert.notEqual(MasterEditorView.valueOf(campo, entry, {}), campo);
});

test('DetailsBlock: the same fields for everyone, and everything that is known is shown', async () => {
  const { DetailsBlock } = await load();
  assert.ok(DetailsBlock.FIELDS.every(f => f.details));
  assert.equal(DetailsBlock.FIELDS.find(f => f.key === 'address.addressLocality').valueFrom({ address: { addressLocality: 'Robledo' } }), 'Robledo');
  assert.ok(['name', 'notes', 'image', 'address.addressCountry'].every(key => DetailsBlock.FIELDS.some(f => f.key === key)));
  assert.deepEqual(DetailsBlock.known([{ key: 'a', label: 'A', value: '600' }, { key: 'b', label: 'B', value: '' }, { key: 'c', label: 'C' }, { key: 'd', label: 'D', value: 0 }]).map(i => i.key), ['a', 'd']);
});

test('MasterEditorView.underOf: lo que no tiene lo sube por memberOf con el mismo campo; si nadie dice nada, lo de su clase', async () => {
  const { DetailsBlock } = await load();
  const street = DetailsBlock.FIELDS.find(f => f.key === 'address.streetAddress');
  const entries = [
    { id: 'club', name: 'CE Pinar', address: { streetAddress: 'Calle Mayor 1' } },
    { id: 'team', name: 'Alevín A' },
    { id: 'kid', name: 'Ana', address: { streetAddress: 'Su casa' } }
  ];
  const above = { entries, memberships: [{ member: 'team', memberOf: 'club' }, { member: 'kid', memberOf: 'team' }] };
  const [, team, kid] = entries;
  assert.deepEqual(MasterEditorView.underOf(street, team, above, {}), { value: 'Calle Mayor 1', from: 'CE Pinar' });
  assert.deepEqual(MasterEditorView.underOf(street, kid, above, {}), { value: 'Calle Mayor 1', from: 'CE Pinar' }, 'sube lo que haga falta, aunque tenga lo suyo');
  assert.equal(MasterEditorView.underOf({ ...street, inherits: false }, team, above, {}), undefined, 'solo los campos que heredan');
  assert.equal(MasterEditorView.underOf(street, team, undefined, {}), undefined, 'sin arbol no hay herencia');
  const before = { key: 'before', inherits: true, fallback: () => 60 };
  assert.deepEqual(MasterEditorView.underOf(before, team, above, {}), { value: 60 }, 'lo de su clase no es de nadie');
});

test('MasterEditorView.underOf: Pepito, de Ventas dentro de Tomasa, lleva el color de Ventas y el telefono de Tomasa; lo mas cercano manda', async () => {
  const { DetailsBlock } = await load();
  const field = (/** @type {string} */ key) => DetailsBlock.FIELDS.find(f => f.key === key);
  const entries = [
    { id: 'tomasa', name: 'Tomasa SL', color: ['#a50044'], telephone: [{ value: '910 000 000' }] },
    { id: 'ventas', name: 'Ventas', color: ['#1565c0'] },
    { id: 'pepito', name: 'Pepito' }
  ];
  const above = { entries, memberships: [{ member: 'pepito', memberOf: 'ventas' }, { member: 'ventas', memberOf: 'tomasa' }] };
  const pepito = entries[2];
  assert.deepEqual(MasterEditorView.underOf(field('color'), pepito, above, {}), { value: '#1565c0', from: 'Ventas' }, 'el de Ventas, no el de Tomasa');
  assert.deepEqual(MasterEditorView.underOf(field('telephone'), pepito, above, {}), { value: [{ value: '910 000 000' }], from: 'Tomasa SL' }, 'Ventas no tiene: se sigue subiendo');
});

test('MasterEditorView.similarity: iguales 1, con una falta casi, sin nada en comun 0; ordena los candidatos de fundir', () => {
  assert.equal(MasterEditorView.similarity('Club Valls B', 'club valls b'), 1);
  assert.ok(MasterEditorView.similarity('Club Valls B', 'Club Vals B') > 0 && MasterEditorView.similarity('Club Valls B', 'Club Vals B') < 1);
  assert.equal(MasterEditorView.similarity('Club Valls B', 'Zebra'), 0);
  assert.ok(MasterEditorView.similarity('Valls', 'Club Valls B') > 0);
});
