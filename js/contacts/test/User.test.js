import test from 'node:test';
import assert from 'node:assert/strict';
import { MasterStore } from '../MasterStore.js';
import { EntryEditor } from '../EntryEditor.js';
import { OrganizationsEntry } from '../OrganizationsEntry.js';

/** A repository whose masters are plain lists; every class of entries is a part of `entries`, as in the app */
const repo = entries => {
  const data = { entries: structuredClone(entries), memberships: [] };
  const file = kind => (OrganizationsEntry.rolesOf(kind) ? 'entries' : kind);
  const self = {
    data,
    storeOf: kind => MasterStore.of(self, kind),
    getMaster: async kind => structuredClone(OrganizationsEntry.rolesOf(kind) ? OrganizationsEntry.ofKind(data[file(kind)], kind) : data[kind] ?? []),
    saveMaster: async (kind, list) => { data[file(kind)] = structuredClone(list); },
    updateMaster: async (kind, change) => {
      const list = await change(structuredClone(OrganizationsEntry.rolesOf(kind) ? OrganizationsEntry.ofKind(data.entries, kind) : data[kind] ?? []));
      if (!list) return;
      data[file(kind)] = OrganizationsEntry.rolesOf(kind) ? OrganizationsEntry.withKind(data.entries, kind, structuredClone(list)) : structuredClone(list);
    },
    updateFile: async () => {},
    read: async () => null,
    names: async () => []
  };
  return self;
};

const ANA = { id: 'ana', roles: ['person', 'user'], name: 'Ana', userName: 'ana.gil' };
const BEA = { id: 'bea', roles: ['person'], name: 'Bea' };

test('a user is a class of entries: its role is user and it is an individual', async () => {
  const r = repo([ANA, BEA, { id: 'club', roles: ['organization'], name: 'Club' }]);
  assert.deepEqual(OrganizationsEntry.rolesOf('users'), ['user']);
  assert.deepEqual((await r.storeOf('users').get()).list.map(e => e.id), ['ana']);
  assert.deepEqual((await r.storeOf('entries').query({ filter: { kind: 'individual' } })).ids, ['ana', 'bea']);
});

test('active: a user that does not say it is active, and the default lives in OrganizationsEntry', async () => {
  assert.equal(OrganizationsEntry.isActive({}), true);
  assert.equal(OrganizationsEntry.isActive({ active: true }), true);
  assert.equal(OrganizationsEntry.isActive({ active: false }), false);
  const r = repo([ANA, { id: 'cy', roles: ['person', 'user'], userName: 'cy', active: false }, { id: 'di', roles: ['person', 'user'], userName: 'di', active: true }]);
  const users = r.storeOf('users');
  assert.deepEqual((await users.query({ filter: { active: true } })).ids, ['ana', 'di']);
  assert.deepEqual((await users.query({ filter: { active: false } })).ids, ['cy']);
});

test('userName: exact, without case or spaces around; and a sort by it', async () => {
  const r = repo([ANA, { id: 'cy', roles: ['person', 'user'], userName: 'Cy' }, BEA]);
  const users = r.storeOf('users');
  assert.deepEqual((await users.query({ filter: { userName: ' ANA.GIL ' } })).ids, ['ana']);
  assert.deepEqual((await users.query({ filter: { userName: 'ana' } })).ids, [], 'not a piece of it');
  assert.deepEqual((await r.storeOf('entries').query({ filter: { userName: 'bea' } })).ids, [], 'who has none is not found');
  assert.deepEqual((await users.query({ sort: [{ property: 'userName', isAscending: false }] })).ids, ['cy', 'ana']);
});

test('the editor gives the user role to a person: userName is trimmed, kept as typed, required, and active is a boolean', async () => {
  const r = repo([BEA]);
  const persons = new EntryEditor(r, 'persons');
  await persons.save('bea', { roles: ['person', 'user'], userName: '  Bea.Roca ', active: false });
  assert.deepEqual(r.data.entries[0], { id: 'bea', roles: ['person', 'user'], name: 'Bea', userName: 'Bea.Roca', active: false });
  await assert.rejects(persons.save('bea', { active: 'yes' }), /verdadero o falso/);
  await persons.save('bea', { active: null });
  assert.equal('active' in r.data.entries[0], false, 'null goes back to the default');
  await assert.rejects(persons.save('bea', { userName: '  ' }), /Falta el nombre de usuario/);
  assert.equal(r.data.entries[0].userName, 'Bea.Roca', 'what is rejected is not saved');
});

test('a user without the person role is an error, when created and when edited', async () => {
  const r = repo([{ id: 'club', roles: ['organization'], name: 'Club' }]);
  await assert.rejects(new EntryEditor(r, 'organizations').save('club', { roles: ['organization', 'user'], userName: 'club' }), /tiene que ser una persona/);
  await assert.rejects(new EntryEditor(r, 'users').create({ name: 'Eve', userName: 'eve' }), /tiene que ser una persona/);
  const made = await new EntryEditor(r, 'users', { newId: () => 'eve1' }).create({ name: 'Eve', userName: 'eve', roles: ['person', 'user'] });
  assert.deepEqual(r.data.entries.find(e => e.id === made.id).roles, ['person', 'user']);
});

test('userName is unique among users, without case, asked to the store with a query', async () => {
  const r = repo([ANA, BEA]);
  const queries = [];
  const real = r.storeOf;
  r.storeOf = kind => { const s = real(kind); const query = s.query.bind(s); s.query = async args => { queries.push([kind, args.filter]); return query(args); }; return s; };
  const persons = new EntryEditor(r, 'persons');
  await assert.rejects(persons.save('bea', { roles: ['person', 'user'], userName: ' ANA.gil' }), /Ya hay un usuario/);
  assert.deepEqual(queries, [['users', { userName: 'ANA.gil' }]]);
  await persons.save('ana', { userName: 'Ana.Gil' });
  assert.equal(r.data.entries[0].userName, 'Ana.Gil', 'its own name again, in another case, is not a clash');
});

test('without the user role there is no account: the editor and a class change both take userName and active away', async () => {
  const r = repo([{ ...ANA, active: false }, BEA]);
  await new EntryEditor(r, 'persons').save('ana', { roles: ['person'] });
  assert.deepEqual(r.data.entries[0], { id: 'ana', roles: ['person'], name: 'Ana' });

  const s = repo([{ ...ANA, active: false }]);
  await OrganizationsEntry.changeKind(s.storeOf('users'), 'users', () => []);
  assert.deepEqual(s.data.entries, [{ id: 'ana', roles: ['person'], name: 'Ana' }]);
});

test('a password is not a field of an entry: whatever the form sends, the editor does not store it', async () => {
  const r = repo([ANA]);
  await new EntryEditor(r, 'users').save('ana', { name: 'Ana G', password: 'secret1', passwordHash: 'abc', hash: 'x', secret: 'y' });
  assert.deepEqual(r.data.entries[0], { ...ANA, name: 'Ana G' });
  await new EntryEditor(r, 'users', { newId: () => 'nuevo' }).create({ name: 'Cy', userName: 'cy', roles: ['person', 'user'], password: 'secret2', passwordHash: 'def' });
  assert.equal(JSON.stringify(r.data.entries).includes('secret'), false);
  assert.equal(JSON.stringify(r.data.entries).includes('abc'), false);
  assert.equal(JSON.stringify(r.data.entries).includes('def'), false);
});
