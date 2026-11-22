
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.js';

const { Floating } = await load();

test('Floating.orderChoices: the preferred ones first and in their order; those that do not exist are ignored, and the rest is not repeated', () => {
  const choices = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }];
  assert.deepEqual(Floating.orderChoices(choices, ['c', 'a', 'zz']), {
    preferred: [{ value: 'c', label: 'C' }, { value: 'a', label: 'A' }],
    others: [{ value: 'b', label: 'B' }]
  });
  assert.deepEqual(Floating.orderChoices(choices), { preferred: [], others: choices });
});

test('Floating.searchChoices: filters what is typed (ignoring accents and case, forgiving a typo) with the preferred ones first', () => {
  const choices = [
    { value: 'a', label: 'CAMP DE FUTBOL MPAL. GERMANS PRADO (1)' },
    { value: 'b', label: 'CAMP D´ESPORTS MPAL. VALLSOMBRA' },
    { value: 'c', label: 'CAMP DE FUTBOL MPAL. DE TIANA' },
    { value: 'd', label: 'ESTADI ZEM DEL CONGOST' }
  ];
  const ids = group => group.map(c => c.value);

  const sin = Floating.searchChoices(choices, ['c'], '');
  assert.deepEqual([ids(sin.preferred), ids(sin.others)], [['c'], ['a', 'b', 'd']], 'sin nada escrito, todas');

  const v = Floating.searchChoices(choices, ['c'], 'valsombra');
  assert.deepEqual([ids(v.preferred), ids(v.others)], [[], ['b']], 'una falta de ortografia se perdona');
  const futbol = Floating.searchChoices(choices, ['c'], 'FÚTBOL');
  assert.deepEqual([ids(futbol.preferred), ids(futbol.others)], [['c'], ['a']], 'sin acentos ni mayusculas, y las preferidas primero');
  const nada = Floating.searchChoices(choices, [], 'zzzz');
  assert.deepEqual([nada.preferred, nada.others], [[], []]);
});
