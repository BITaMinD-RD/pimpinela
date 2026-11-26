import test from 'node:test';
import assert from 'node:assert/strict';
import { Duplicates } from '../Duplicates.js';
import { EntryEditor } from '../EntryEditor.js';
import { References } from '../References.js';
import { MasterStore } from '../MasterStore.js';

/** A repository whose masters are plain lists (same pattern as the other tests) */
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

// Teams are members of a department and have members of their own: the table points both ways
const LINKS = new References([
  { target: 'teams', collection: 'memberships', path: '*.member', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' },
  { target: 'teams', collection: 'memberships', path: '*.memberOf', one: 'pertenencia', many: 'pertenencias', summary: 'memberships' }
]);

const team = (id, extra = {}) => ({ id, roles: ['team'], ...extra });

test('the same source (provider and ref) is the same thing whatever the names are', () => {
  const entries = [
    team('a', { name: 'Support North', sources: [{ provider: 'odoo', ref: '7' }] }),
    team('b', { name: 'Helpdesk', sources: [{ provider: 'odoo', ref: '7' }, { provider: 'ldap', ref: 'cn=h' }] }),
    team('c', { name: 'Other', sources: [{ provider: 'ldap', ref: '7' }] })
  ];
  const { auto, proposals } = Duplicates.find(entries, []);
  assert.deepEqual(auto.map(g => [g.reason, g.ids]), [['sameSource', ['a', 'b']]]);
  assert.deepEqual(auto[0].via, [{ reason: 'sameSource', ids: ['a', 'b'], provider: 'odoo', ref: '7' }]);
  assert.deepEqual(proposals, []);
});

test('sources without ref (survey) are not the same source', () => {
  const entries = [team('a', { name: 'X', sources: [{ provider: 'survey' }] }), team('b', { name: 'Y', sources: [{ provider: 'survey' }] })];
  assert.deepEqual(Duplicates.find(entries, []).auto, []);
});

test('transitive: A~B by one source and B~C by another is one group, and the most pointed at stays', () => {
  const entries = [
    team('a', { name: 'A', sources: [{ provider: 'odoo', ref: '1' }] }),
    team('b', { name: 'B', sources: [{ provider: 'odoo', ref: '1' }, { provider: 'ldap', ref: 'x' }] }),
    team('c', { name: 'C', sources: [{ provider: 'ldap', ref: 'x' }] })
  ];
  const memberships = [{ id: 'm1', member: 'p', memberOf: 'c' }, { id: 'm2', member: 'q', memberOf: 'c' }, { id: 'm3', member: 'b', memberOf: 'd' }];
  const { auto } = Duplicates.find(entries, memberships);
  assert.equal(auto.length, 1);
  assert.deepEqual(auto[0].ids, ['a', 'b', 'c']);
  assert.equal(auto[0].keep, 'c', 'c has two memberships pointing at it, b one');
  assert.equal(Duplicates.find(entries, []).auto[0].keep, 'a', 'a tie goes to the first in the list, the oldest');
});

test('identical in everything, memberships included, goes alone; the membership order, id, pref and position do not count', () => {
  const entries = [
    team('a', { name: 'Same', roles: ['team', 'site'] }),
    team('b', { name: 'Same', roles: ['site', 'team'] })
  ];
  const memberships = [
    { id: '1', member: 'a', memberOf: 'dep', pref: 1 }, { id: '2', member: 'a', memberOf: 'x', roleName: 'attends' },
    { id: '3', member: 'b', memberOf: 'x', roleName: 'attends', pref: 5 }, { id: '4', member: 'b', memberOf: 'dep', position: 9 }
  ];
  const { auto, proposals } = Duplicates.find(entries, memberships);
  assert.deepEqual(auto.map(g => [g.reason, g.ids]), [['identical', ['a', 'b']]]);
  assert.deepEqual(proposals, [], 'what is merged by itself is not proposed too');
});

test('the same name with different memberships is only proposed, never merged by itself', () => {
  const entries = [team('a', { name: 'Club B' }), team('b', { name: 'Club B' }), team('c', { name: 'Other' })];
  const memberships = [{ id: '1', member: 'a', memberOf: 'club1' }, { id: '2', member: 'b', memberOf: 'club2' }];
  const { auto, proposals } = Duplicates.find(entries, memberships);
  assert.deepEqual(auto, []);
  assert.deepEqual(proposals.map(g => [g.reason, g.ids]), [['sameName', ['a', 'b']]]);
  // different role in the same group, or other members, are different things too
  const roles = Duplicates.find([team('a', { name: 'N' }), team('b', { name: 'N' })],
    [{ id: '1', member: 'a', memberOf: 'g', roleName: 'r1' }, { id: '2', member: 'b', memberOf: 'g', roleName: 'r2' }]);
  assert.deepEqual(roles.auto, []);
  const members = Duplicates.find([team('a', { name: 'N' }), team('b', { name: 'N' })], [{ id: '1', member: 'p', memberOf: 'a' }]);
  assert.deepEqual(members.auto, []);
});

test('the name that counts is the one that is seen: a nameless team is its club plus its letter', () => {
  const entries = [{ id: 'club1', roles: ['organization'], name: 'Club 1' }, { id: 'club2', roles: ['organization'], name: 'Club 2' },
    team('a', { familyName: 'B' }), team('b', { familyName: 'B' })];
  const memberships = [{ id: '1', member: 'a', memberOf: 'club1' }, { id: '2', member: 'b', memberOf: 'club2' }];
  assert.deepEqual(Duplicates.find(entries, memberships).proposals, [], 'Club 1 B and Club 2 B are not even the same name');
});

test('the same phone or mail is proposed', () => {
  const entries = [team('a', { name: 'A', telephone: [{ value: '+34 600 111 222' }] }), team('b', { name: 'B', telephone: [{ value: '34600111222' }] }),
    team('c', { name: 'C', email: [{ value: 'X@Y.org' }] }), team('d', { name: 'D', email: [{ value: 'x@y.org' }] })];
  assert.deepEqual(Duplicates.find(entries, []).proposals.map(g => [g.reason, g.ids]), [['sameValue', ['a', 'b']], ['sameValue', ['c', 'd']]]);
});

test('rank: most alike first, then alphabetical, and a similarity can be given', () => {
  const me = { id: 'm', name: 'Atletic Valls B' };
  const others = [{ id: '1', name: 'Zebra' }, { id: '2', name: 'Valls Atletic' }, { id: '3', name: 'Atletic Valls B' }, { id: '4', name: 'Beta' }, { id: 'm', name: 'Atletic Valls B' }];
  assert.deepEqual(Duplicates.rank(me, others).map(e => e.id), ['3', '2', '4', '1']);
  const reversed = Duplicates.rank(me, others, { similarity: (a, b) => -b.length });
  assert.equal(reversed[0].id, '4');
});

test('groupsOf names the groups of an entry, the main one first', () => {
  const entries = [{ id: 'g1', name: 'Club 1' }, { id: 'g2', name: 'Club 2' }, { id: 'g3', name: 'Cup' }];
  const memberships = [{ id: '1', member: 't', memberOf: 'g2', pref: 2 }, { id: '2', member: 't', memberOf: 'g1', pref: 1 }];
  assert.deepEqual(Duplicates.groupsOf('t', entries, memberships), ['Club 1', 'Club 2']);
  assert.deepEqual(Duplicates.groupsOf('t', entries, memberships, g => g.id), ['g1', 'g2']);
});

test('mergeAll through EntryEditor: memberships are re-pointed and no row is left twice', async () => {
  const teams = [team('a', { name: 'A', sources: [{ provider: 'odoo', ref: '1' }] }), team('b', { name: 'B', sources: [{ provider: 'odoo', ref: '1' }] })];
  const memberships = [
    { id: '1', member: 'a', memberOf: 'dep' }, { id: '2', member: 'b', memberOf: 'dep' },   // both in the same group
    { id: '3', member: 'b', memberOf: 'dep', roleName: 'attends' },                          // another role in it: stays
    { id: '4', member: 'p', memberOf: 'a' }, { id: '5', member: 'p', memberOf: 'b' },        // the same person in both
    { id: '6', member: 'q', memberOf: 'b' }
  ];
  const r = repo({ entries: structuredClone(teams), teams, memberships });
  const editor = new EntryEditor(r, 'teams', {});
  editor.links = LINKS;
  const { auto } = Duplicates.find(teams, memberships);
  const done = await Duplicates.mergeAll(editor, auto);
  assert.deepEqual(done.map(d => [d.reason, d.keep, d.merged]), [['sameSource', 'b', ['a']]]);
  assert.deepEqual(r.data.teams.map(t => t.id), ['b']);
  const rows = r.data.memberships.map(({ id, ...m }) => `${m.member}>${m.memberOf}${m.roleName ? `:${m.roleName}` : ''}`).sort();
  assert.deepEqual(rows, ['b>dep', 'b>dep:attends', 'p>b', 'q>b']);
});

test('EntryEditor.merge: a team merged into its own group leaves no membership pointing at itself', async () => {
  const teams = [team('a', { name: 'A' }), team('b', { name: 'B' })];
  const r = repo({ entries: structuredClone(teams), teams, memberships: [{ id: '1', member: 'a', memberOf: 'b' }] });
  const editor = new EntryEditor(r, 'teams', {});
  editor.links = LINKS;
  await editor.merge('b', 'a');
  assert.deepEqual(r.data.memberships, []);
});
