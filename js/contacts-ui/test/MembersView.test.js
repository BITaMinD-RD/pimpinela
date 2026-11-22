import test from 'node:test';
import assert from 'node:assert/strict';
import { MembersView } from '../MembersView.js';

const choices = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];

test('MembersView.offered: with once, what is already there is not offered; without once, everything (another role in the same place is another membership)', () => {
  const mine = [{ id: 'm1', member: 'u', memberOf: 'a' }];
  assert.deepEqual(MembersView.offered(choices, mine, 'memberOf', true).map(c => c.value), ['b']);
  assert.deepEqual(MembersView.offered(choices, mine, 'memberOf', false).map(c => c.value), ['a', 'b']);
});

import { MasterStore } from '../../contacts/MasterStore.js';

const reposOf = lists => {
  const self = { storeOf: kind => MasterStore.of(self, kind), getMaster: async kind => structuredClone(lists[kind] ?? []), updateMaster: async () => {} };
  return self;
};

test('MembersView.inheritedSite: a team without a site of its own says the one of its club; with its own, or with none above, nothing', async () => {
  const entries = [
    { id: 'club', roles: ['organization'], name: 'Club Pinar' }, { id: 'team', roles: ['team'], name: 'B' }, { id: 'field', roles: ['site'], name: 'Campo Norte', lat: 1, lon: 1 },
    { id: 'own', roles: ['team'], name: 'C' }, { id: 'mine', roles: ['site'], name: 'Pista', lat: 2, lon: 2 }, { id: 'lone', roles: ['team'], name: 'D' }
  ];
  const memberships = [
    { id: '1', member: 'team', memberOf: 'club' }, { id: '2', member: 'field', memberOf: 'club' },
    { id: '3', member: 'own', memberOf: 'club' }, { id: '4', member: 'mine', memberOf: 'own' }
  ];
  const repo = reposOf({ entries, sites: entries.filter(e => e.roles.includes('site')), memberships });
  assert.equal(await MembersView.inheritedSite(repo, { id: 'team' }), 'Sede: Campo Norte, la de Club Pinar.');
  assert.equal(await MembersView.inheritedSite(repo, { id: 'own' }), undefined);
  assert.equal(await MembersView.inheritedSite(repo, { id: 'lone' }), undefined);
});
