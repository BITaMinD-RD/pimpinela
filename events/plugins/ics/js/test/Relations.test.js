import test from 'node:test';
import assert from 'node:assert/strict';
import { Relations } from '../Relations.js';

const relation = (keys, gap) => ({ '@type': 'Relation', relation: Object.fromEntries(keys.map(key => [key, true])), ...(gap && { 'events.gap': gap }) });
const lines = map => Object.fromEntries([...map].map(([uid, properties]) => [uid, properties.map(({ params, value }) => ({ params, value }))]));

// MODEL 2.6: the gathering and the trip out go before, the shower and the trip back go after, all in the group of the day
const GROUP = { '@type': 'Relation', relation: { parent: true } };
const DAY = [
  { uid: 'out@x', relatedTo: { 'gameday@x': GROUP, 'gathering@x': relation(['finishtostart']) } },
  { uid: 'gathering@x', relatedTo: { 'gameday@x': GROUP, 'match@x': relation(['finishtostart'], 'PT15M') } },
  { uid: 'match@x', relatedTo: { 'gameday@x': GROUP } },
  { uid: 'shower@x', relatedTo: { 'gameday@x': GROUP, 'match@x': relation(['starttofinish']) } },
  { uid: 'back@x', relatedTo: { 'gameday@x': GROUP, 'shower@x': relation(['starttofinish'], 'PT5M') } }
];

test('write: a relation on an event that goes before stays on it, with its gap, and the one on an event that goes after is written on the one it follows, marked', () => {
  const written = lines(Relations.write(DAY));
  assert.deepEqual(written['out@x'], [
    { params: { RELTYPE: 'PARENT' }, value: 'gameday@x' }, { params: { RELTYPE: 'FINISHTOSTART' }, value: 'gathering@x' }]);
  assert.deepEqual(written['gathering@x'], [
    { params: { RELTYPE: 'PARENT' }, value: 'gameday@x' }, { params: { RELTYPE: 'FINISHTOSTART', GAP: 'PT15M' }, value: 'match@x' }]);
  assert.deepEqual(written['match@x'], [
    { params: { RELTYPE: 'PARENT' }, value: 'gameday@x' }, { params: { RELTYPE: 'FINISHTOSTART', 'X-PIM-KEY': 'starttofinish' }, value: 'shower@x' }]);
  assert.deepEqual(written['shower@x'], [
    { params: { RELTYPE: 'PARENT' }, value: 'gameday@x' }, { params: { RELTYPE: 'FINISHTOSTART', GAP: 'PT5M', 'X-PIM-KEY': 'starttofinish' }, value: 'back@x' }]);
  assert.deepEqual(written['back@x'], [{ params: { RELTYPE: 'PARENT' }, value: 'gameday@x' }]);
});

test('read: what write gave comes back as the keys each event had, the ones on the other event put on the placed one', () => {
  const written = Relations.write(DAY);
  const read = Relations.read([...written].map(([uid, properties]) => ({ uid, properties })));
  for (const event of DAY) assert.deepEqual(read.get(event.uid), event.relatedTo, event.uid);
});

test('write: a relation that has to go on an event that is not in the file does not go out; one that stays where it is goes, even to an event that is not there', () => {
  const alone = Relations.write([DAY[3], DAY[1]]);
  assert.deepEqual(lines(alone)['shower@x'], [{ params: { RELTYPE: 'PARENT' }, value: 'gameday@x' }]);
  assert.deepEqual(lines(alone)['gathering@x'].map(line => line.value), ['gameday@x', 'match@x']);
});

test('the other two temporal relations are their own mirror and stay on the event that carries them; GAP is left out when it is PT0S and a lead (negative) is kept', () => {
  const events = [
    { uid: 'a', relatedTo: { b: relation(['starttostart'], '-PT10M'), c: relation(['finishtofinish'], 'PT0S') } },
    { uid: 'b' }, { uid: 'c' }];
  const written = lines(Relations.write(events));
  assert.deepEqual(written.a, [{ params: { RELTYPE: 'STARTTOSTART', GAP: '-PT10M' }, value: 'b' }, { params: { RELTYPE: 'FINISHTOFINISH' }, value: 'c' }]);
  const read = Relations.read([{ uid: 'a', properties: Relations.write(events).get('a') }]);
  assert.deepEqual(read.get('a'), { b: relation(['starttostart'], '-PT10M'), c: relation(['finishtofinish']) });
});

test('other keys, several keys on one uid, a line from another producer with no RELTYPE or with a mark it does not need, and a relation that is not true', () => {
  const events = [{ uid: 'a', relatedTo: { p: relation(['parent', 'first']), q: relation(['next', 'child']), r: { relation: { parent: false } }, s: relation(['Not Valid']) } }];
  const written = Relations.write(events);
  assert.deepEqual(lines(written).a.map(line => [line.params.RELTYPE, line.value]), [['PARENT', 'p'], ['FIRST', 'p'], ['NEXT', 'q'], ['CHILD', 'q']]);
  assert.deepEqual(Relations.read([{ uid: 'a', properties: written.get('a') }]).get('a'), { p: relation(['parent', 'first']), q: relation(['next', 'child']) });
  const foreign = Relations.read([
    { uid: 'a', properties: [{ name: 'RELATED-TO', params: {}, value: 'g@x' }, { name: 'RELATED-TO', params: { RELTYPE: 'SIBLING' }, value: 'b\\,c' },
      { name: 'RELATED-TO', params: { RELTYPE: 'FINISHTOSTART', GAP: 'soon', 'X-PIM-KEY': 'starttofinish' }, value: 'nobody@x' }] }]);
  assert.deepEqual(foreign.get('a'), { 'g@x': relation(['parent']), 'b,c': relation(['sibling']), 'nobody@x': relation(['finishtostart']) });
});
