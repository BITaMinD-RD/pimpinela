import test from 'node:test';
import assert from 'node:assert/strict';
import { Membership } from '../Membership.js';
import { MasterStore } from '../MasterStore.js';
import { MembershipEditor } from '../MembershipEditor.js';
import { EntryEditor } from '../EntryEditor.js';

Membership.addLooseRole('attends');

/** A repository whose masters are plain lists (same pattern as `StoreWrite.test.js`) */
const repo = lists => {
  const data = structuredClone(lists);
  const self = {
    data,
    storeOf: kind => MasterStore.of(self, kind),
    getMaster: async kind => structuredClone(data[kind] ?? []),
    saveMaster: async (kind, list) => { data[kind] = structuredClone(list); },
    updateMaster: async (kind, change) => {
      const list = await change(structuredClone(data[kind] ?? []));
      if (list) data[kind] = structuredClone(list);
    },
    updateFile: async () => {},
    read: async () => null,
    names: async () => []
  };
  return self;
};

test('Membership.inMember: by pref, and the ones without it behind and in list order', () => {
  const list = [
    { id: 'a', member: 'p', memberOf: 'x' }, { id: 'b', member: 'p', memberOf: 'y', pref: 2 },
    { id: 'c', member: 'q', memberOf: 'x' }, { id: 'd', member: 'p', memberOf: 'z', pref: 1 }, { id: 'e', member: 'p', memberOf: 'w' }
  ];
  assert.deepEqual(Membership.inMember(list, 'p').map(m => m.id), ['d', 'b', 'a', 'e']);
  assert.equal(Membership.groupByMember(list).get('p'), 'z');
});

test('data stored without pref gives the same principal as before: the first non-loose one in the list', () => {
  const old = [
    { id: 'l', member: 'p', memberOf: 'consortium', roleName: 'attends' }, { id: 'a', member: 'p', memberOf: 'tomasa' },
    { id: 'b', member: 'p', memberOf: 'acme' }, { id: 'c', member: 'q', memberOf: 'acme' }
  ];
  assert.deepEqual([...Membership.groupByMember(old)], [['p', 'tomasa'], ['q', 'acme']]);
  assert.equal(Membership.inMember(old, 'p').find(m => !Membership.isLoose(m)).id, 'a');
});

test('Membership.placed and reordered(member) only change fields (and add the created one): the list keeps its order', () => {
  const list = [
    { id: 'a', member: 'p', memberOf: 'tomasa' }, { id: 'o', member: 'q', memberOf: 'tomasa' },
    { id: 'b', member: 'p', memberOf: 'acme' }, { id: 'l', member: 'p', memberOf: 'consortium', roleName: 'attends' }
  ];
  const placed = Membership.placed(list, 'p', 'nuevo', 'n1');
  assert.deepEqual(placed.map(m => m.id), ['o', 'b', 'l', 'n1'], 'the old principal goes, the created one is behind');
  assert.deepEqual(placed.find(m => m.id === 'n1'), { id: 'n1', member: 'p', memberOf: 'nuevo', pref: 1 });
  assert.equal(placed.find(m => m.id === 'b').pref, 2);
  assert.equal(placed.find(m => m.id === 'l').pref, undefined, 'loose ones get no pref');
  assert.equal(Membership.groupByMember(placed).get('p'), 'nuevo');

  const swapped = Membership.reordered(placed, ['b', 'n1'], 'member');
  assert.deepEqual(swapped.map(m => m.id), placed.map(m => m.id), 'same order in the list');
  assert.deepEqual(swapped.map(({ pref, ...m }) => m), placed.map(({ pref, ...m }) => m), 'only pref differs');
  assert.equal(Membership.groupByMember(swapped).get('p'), 'acme');
  assert.equal(swapped.find(m => m.id === 'l').pref, undefined);
});

test('MembershipEditor.reorder(member) writes through the store with only pref updates', async () => {
  const r = repo({
    persons: [{ id: 'p' }], teams: [{ id: 't1' }, { id: 't2' }], organizations: [],
    memberships: [{ id: 'm1', member: 'p', memberOf: 't1' }, { id: 'm2', member: 'p', memberOf: 't2' }]
  });
  const sets = [];
  const real = r.storeOf.bind(r);
  r.storeOf = kind => { const s = real(kind); const set = s.set.bind(s); s.set = async args => { sets.push(args); return set(args); }; return s; };
  const editor = new MembershipEditor(r);
  await editor.reorder(['m2', 'm1'], 'member');
  assert.equal(sets.length, 1);
  assert.deepEqual(sets[0].create ?? {}, {});
  assert.deepEqual(sets[0].destroy ?? [], []);
  assert.deepEqual(sets[0].update, { m1: { pref: 2 }, m2: { pref: 1 } });
  assert.deepEqual(r.data.memberships.map(m => m.id), ['m1', 'm2']);
  assert.equal(Membership.groupByMember(r.data.memberships).get('p'), 't2');
});

test('EntryEditor places a team through the store: the new membership is a create and the others only change pref', async () => {
  const r = repo({
    entries: [{ id: 'o1', roles: ['organization'], name: 'O1' }, { id: 'o2', roles: ['organization'], name: 'O2' }, { id: 'o3', roles: ['organization'], name: 'O3' }, { id: 't', roles: ['team'] }], teams: [{ id: 't', roles: ['team'] }],
    memberships: [{ id: 'm1', member: 't', memberOf: 'o1' }, { id: 'm0', member: 't', memberOf: 'x', roleName: 'attends' }, { id: 'm2', member: 't', memberOf: 'o2' }]
  });
  const sets = [];
  const real = r.storeOf.bind(r);
  r.storeOf = kind => { const s = real(kind); const set = s.set.bind(s); s.set = async args => { if (kind === 'memberships') sets.push(args); return set(args); }; return s; };
  await new EntryEditor(r, 'teams', {}).save('t', { parentOrganization: 'o3' });
  assert.equal(sets.length, 1);
  assert.deepEqual(sets[0].destroy ?? [], ['m1'], 'the old principal goes, as before');
  assert.deepEqual(Object.values(sets[0].create).map(({ id, ...m }) => m), [{ member: 't', memberOf: 'o3', pref: 1 }]);
  assert.deepEqual(sets[0].update, { m2: { pref: 2 } }, 'the rest only change pref; the loose one is not touched');
  assert.equal(Membership.groupByMember(r.data.memberships).get('t'), 'o3');
});

const HIERARCHY = [
  { id: 'h1', member: 'ana', memberOf: 'sales' },
  { id: 'h2', member: 'ana', memberOf: 'support' },
  { id: 'h3', member: 'sales', memberOf: 'acme' },
  { id: 'h4', member: 'support', memberOf: 'acme' },
  { id: 'h5', member: 'acme', memberOf: 'holding' },
  { id: 'h6', member: 'ana', memberOf: 'consortium', roleName: 'attends' },
  { id: 'h7', member: 'consortium', memberOf: 'holding' }
];

test('Membership.reach goes up through every level and branch, and down through every level', () => {
  assert.deepEqual([...Membership.reach(HIERARCHY, 'ana', 'up')].sort(), ['acme', 'ana', 'holding', 'sales', 'support']);
  assert.deepEqual([...Membership.reach(HIERARCHY, 'acme', 'down')].sort(), ['acme', 'ana', 'sales', 'support']);
  assert.deepEqual([...Membership.reach(HIERARCHY, 'nobody', 'up')], ['nobody'], 'an unknown id only reaches itself');
});

test('Membership.reach does not follow the loose memberships', () => {
  assert.equal(Membership.reach(HIERARCHY, 'ana', 'up').has('consortium'), false);
  assert.equal(Membership.reach(HIERARCHY, 'consortium', 'down').has('ana'), false);
  assert.equal(Membership.reach(HIERARCHY, 'holding', 'down').has('consortium'), true, 'a non-loose one into the same group is followed');
});

test('Membership.reach ends on a cycle', () => {
  const cycle = [{ member: 'a', memberOf: 'b' }, { member: 'b', memberOf: 'c' }, { member: 'c', memberOf: 'a' }];
  assert.deepEqual([...Membership.reach(cycle, 'a', 'up')].sort(), ['a', 'b', 'c']);
  assert.deepEqual([...Membership.reach(cycle, 'a', 'down')].sort(), ['a', 'b', 'c']);
});

test('MembershipEditor refuses a membership that closes a cycle, on create and on save, and accepts the loose one', async () => {
  const r = repo({
    persons: [], organizations: [{ id: 'acme' }], teams: [{ id: 'sales' }, { id: 'kids' }, { id: 'other' }],
    memberships: [{ id: 'm1', member: 'sales', memberOf: 'acme' }, { id: 'm2', member: 'kids', memberOf: 'sales' }]
  });
  const editor = new MembershipEditor(r, undefined, { members: ['persons', 'teams', 'organizations'], groups: ['organizations', 'teams'] });
  await assert.rejects(editor.create({ member: 'acme', memberOf: 'kids' }), /Un grupo no puede estar dentro de lo que cuelga de él/);
  await assert.rejects(editor.create({ member: 'sales', memberOf: 'kids' }), /Un grupo no puede/);
  await assert.rejects(editor.save('m1', { memberOf: 'kids' }), /Un grupo no puede/, 'changing one to close a cycle');
  assert.deepEqual(r.data.memberships.map(m => m.memberOf), ['acme', 'sales'], 'nothing changed');
  await editor.create({ member: 'other', memberOf: 'kids' });
  await editor.save('m2', { memberOf: 'acme' });
  assert.equal(r.data.memberships.find(m => m.id === 'm2').memberOf, 'acme', 'the one being changed does not count against itself');
  await editor.create({ member: 'acme', memberOf: 'kids', roleName: 'attends' });
});
