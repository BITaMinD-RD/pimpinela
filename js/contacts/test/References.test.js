import test from 'node:test';
import assert from 'node:assert/strict';
import { References } from '../References.js';
import { OrganizationsEntry } from '../OrganizationsEntry.js';
import { MasterStore } from '../MasterStore.js';

/** A repository with the entries and the memberships as plain lists, and the kinds as parts of the entries */
const repo = data => {
  const self = {
    data: structuredClone(data),
    storeOf: kind => MasterStore.of(self, kind),
    getMaster: async kind => structuredClone(OrganizationsEntry.rolesOf(kind) ? OrganizationsEntry.ofKind(self.data.entries, kind) : self.data[kind] ?? []),
    updateMaster: async (kind, change) => {
      const list = await change(await self.getMaster(kind));
      if (!list) return;
      if (OrganizationsEntry.rolesOf(kind)) self.data.entries = OrganizationsEntry.withKind(self.data.entries, kind, list);
      else self.data[kind] = structuredClone(list);
    },
    updateFile: async () => {},
    read: async () => null,
    names: async () => []
  };
  return self;
};

const DATA = {
  entries: [
    { id: 'ops', roles: ['team'], name: 'Operations' },
    { id: 'depot', roles: ['site'], name: 'Depot' },
    { id: 'ana', roles: ['person'], name: 'Ana' },
    { id: 'sales', roles: ['team'], name: 'Sales' }
  ],
  memberships: [
    { id: 'm1', member: 'depot', memberOf: 'ops' },
    { id: 'm2', member: 'ana', memberOf: 'ops' },
    { id: 'm3', member: 'depot', memberOf: 'sales' }
  ]
};

test('a site placed in a team goes with the team, and a person in it still blocks it', async () => {
  const links = new References();
  const r = repo(DATA);
  assert.deepEqual(await links.count(r, 'teams', 'ops'), [{ count: 1, one: 'pertenencia', many: 'pertenencias' }], 'only the person');
  assert.deepEqual(await links.count(r, 'teams', 'sales'), [], 'only a site: nothing blocks');

  const summary = { files: [] };
  await links.clean(r, 'teams', 'sales', summary);
  assert.deepEqual(r.data.memberships.map(m => m.id), ['m1', 'm2'], 'the placement is gone with the team');
  assert.equal(summary.memberships, 1);
  // what is not a site is left alone, and so is the site itself
  await links.clean(r, 'teams', 'ops', { files: [] });
  assert.deepEqual(r.data.memberships.map(m => m.id), ['m2']);
  assert.ok(r.data.entries.some(e => e.id === 'depot'));
});

test('where: the kind of what the row points at is looked up in the store of that kind, and what is unknown is of no kind', async () => {
  const links = new References([
    { target: 'teams', collection: 'memberships', path: '*.memberOf', one: 'pertenencia', many: 'pertenencias', where: { field: 'member', kind: 'persons' } }
  ]);
  const r = repo({ ...DATA, memberships: [...DATA.memberships, { id: 'm4', member: 'ghost', memberOf: 'ops' }] });
  assert.deepEqual(await links.count(r, 'teams', 'ops'), [{ count: 1, one: 'pertenencia', many: 'pertenencias' }]);
});
