import test from 'node:test';
import assert from 'node:assert/strict';
import { Stretch } from '../Stretch.js';
import { LocalDateTime } from '../LocalDateTime.js';

const at = text => LocalDateTime.parseUtc(text);
const fails = type => error => error.type === type;

test('rewrite: after and before of one condition become one stretch, at any depth, and the rest of the condition stays', () => {
  const filter = { operator: 'OR', conditions: [{ after: '2026-12-06T00:00:00Z', before: '2026-12-07T00:00:00Z', role: 'core' }, { operator: 'NOT', conditions: [{ before: '2026-12-01T00:00:00Z' }] }, { title: 'x' }] };
  assert.deepEqual(Stretch.rewrite(filter), { operator: 'OR', conditions: [
    { role: 'core', '@stretch': { after: at('2026-12-06T00:00:00Z'), before: at('2026-12-07T00:00:00Z') } },
    { operator: 'NOT', conditions: [{ '@stretch': { after: undefined, before: at('2026-12-01T00:00:00Z') } }] },
    { title: 'x' }
  ] });
  assert.equal(Stretch.rewrite(null), null);
  assert.deepEqual(Stretch.rewrite({ title: 'x' }), { title: 'x' });
});

test('rewrite: a bound that is neither a UTCDateTime nor a LocalDateTime is invalidArguments, and a name of the inside is not for clients', () => {
  for (const bad of ['tomorrow', '2026-12-06', 5, null]) assert.throws(() => Stretch.rewrite({ after: bad }), fails('invalidArguments'), String(bad));
  // with no Z it is a wall time of the zone of the query
  assert.deepEqual(Stretch.rewrite({ after: '2026-12-06T09:00:00' }, 'Europe/Madrid'), { '@stretch': { after: at('2026-12-06T08:00:00Z'), before: undefined } });
  assert.deepEqual(Stretch.rewrite({ after: '2026-12-06T09:00:00' }), { '@stretch': { after: at('2026-12-06T09:00:00Z'), before: undefined } });
  assert.deepEqual(Stretch.window({ after: '2026-12-06T09:00:00', before: '2026-12-06T10:00:00Z' }, 'Europe/Madrid'), { after: at('2026-12-06T08:00:00Z'), before: at('2026-12-06T10:00:00Z') });
  assert.throws(() => Stretch.rewrite({ '@stretch': { after: 1 } }), fails('unsupportedFilter'));
});

test('window: the stretch every event of the answer has to respect, from the condition and from the ANDs, not from OR or NOT', () => {
  const [a, b, c, d] = ['2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z', '2026-12-03T00:00:00Z', '2026-12-08T00:00:00Z'].map(at);
  assert.deepEqual(Stretch.window({ after: '2026-12-01T00:00:00Z', before: '2026-12-10T00:00:00Z' }), { after: a, before: b });
  assert.deepEqual(Stretch.window({ operator: 'AND', conditions: [{ after: '2026-12-01T00:00:00Z', before: '2026-12-10T00:00:00Z' }, { after: '2026-12-03T00:00:00Z' }, { before: '2026-12-08T00:00:00Z', title: 'x' }] }), { after: c, before: d });
  assert.deepEqual(Stretch.window({ operator: 'OR', conditions: [{ after: '2026-12-01T00:00:00Z', before: '2026-12-10T00:00:00Z' }] }), {});
  assert.deepEqual(Stretch.window({ operator: 'NOT', conditions: [{ after: '2026-12-01T00:00:00Z' }] }), {});
  assert.deepEqual(Stretch.window({ title: 'x' }), { after: undefined, before: undefined });
  assert.deepEqual(Stretch.window(null), {});
});

test('matches: a row with a span uses the stretch rule; a recurring one that is not expanded is in if one of its times is', () => {
  const row = { '@span': { start: at('2026-12-06T16:00:00Z'), end: at('2026-12-06T17:00:00Z') } };
  assert.equal(Stretch.matches(row, { after: at('2026-12-06T16:30:00Z'), before: at('2026-12-06T18:00:00Z') }), true);
  assert.equal(Stretch.matches(row, { after: at('2026-12-06T17:00:00Z') }), false);
  assert.equal(Stretch.matches({ '@span': null }, {}), false);
  const weekly = { id: 'w', start: '2026-12-01T09:00:00', timeZone: 'UTC', duration: 'PT1H', recurrenceRules: [{ frequency: 'weekly', count: 3 }], '@recurring': true, '@zone': 'UTC' };
  assert.equal(Stretch.matches(weekly, { after: at('2026-12-02T00:00:00Z'), before: at('2026-12-08T00:00:00Z') }), false);
  assert.equal(Stretch.matches(weekly, { after: at('2026-12-02T00:00:00Z'), before: at('2026-12-08T09:00:01Z') }), true);
  assert.equal(Stretch.matches(weekly, { after: at('2026-12-15T09:30:00Z') }), true);
  assert.equal(Stretch.matches(weekly, { after: at('2026-12-15T10:00:00Z') }), false);
  assert.equal(Stretch.matches({ ...weekly, recurrenceRules: [{ frequency: 'weekly' }] }, { after: at('2090-01-01T00:00:00Z') }), true);
});

test('wallWindow: the stretch in the wall time of a zone, with the length of the event before it and a day of slack at each side', () => {
  const event = { duration: 'P1DT2H' };
  const { from, to } = Stretch.wallWindow(event, 'UTC', { after: at('2026-12-10T00:00:00Z'), before: at('2026-12-11T00:00:00Z') });
  assert.equal(LocalDateTime.format(from), '2026-12-06T22:00:00');
  assert.equal(LocalDateTime.format(to), '2026-12-13T00:00:00');
  assert.deepEqual(Stretch.wallWindow(event, 'UTC', {}), { from: -Infinity, to: Infinity });
});
