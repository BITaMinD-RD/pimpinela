import test from 'node:test';
import assert from 'node:assert/strict';
import { MasterStore } from '../../contacts/MasterStore.js';
import { OrganizationsEntry } from '../../contacts/OrganizationsEntry.js';
import { UsersEditor } from '../UsersEditor.js';
import { UsersDirectory } from '../UsersDirectory.js';
import { PasswordChange } from '../PasswordChange.js';
import { UsersView } from '../UsersView.js';

/** A repository whose masters are plain lists; every class of entries is a part of `entries`, as in the app. `queries` keeps what was asked to the stores */
const repo = (entries, memberships = []) => {
  const data = { entries: structuredClone(entries), memberships: structuredClone(memberships) };
  const queries = [];
  const file = kind => (OrganizationsEntry.rolesOf(kind) ? 'entries' : kind);
  const self = {
    data, queries,
    storeOf: kind => {
      const store = MasterStore.of(self, kind);
      const query = store.query.bind(store);
      store.query = async args => { queries.push([kind, args]); return query(args); };
      return store;
    },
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

const ANA = { id: 'ana', roles: ['person', 'user'], name: 'Ana', familyName: 'Gil', userName: 'ana.gil' };
const BEA = { id: 'bea', roles: ['person', 'organization'], name: 'Bea' };
const CY = { id: 'cy', roles: ['person', 'user'], name: 'Cy', userName: 'Cy', active: false };
const ADMINS = { id: 'admins', roles: ['organization'], name: 'Administradores' };
const SUPPORT = { id: 'support', roles: ['team'], name: 'Soporte' };
const CLUB = { id: 'club', roles: ['organization'], name: 'Club' };
const ENTRIES = [ANA, BEA, CY, ADMINS, SUPPORT, CLUB];
// Ana is in Soporte and Soporte in Administradores, and in the Club too; Cy is in none
const MEMBERSHIPS = [
  { id: 'm1', member: 'ana', memberOf: 'support' }, { id: 'm2', member: 'support', memberOf: 'admins' }, { id: 'm4', member: 'ana', memberOf: 'club' }
];

test('the list comes sorted by userName by the store, not by the editor', async () => {
  const r = repo([{ ...ANA, userName: 'zeta' }, CY, { ...BEA, roles: ['person', 'user'], userName: 'Bea' }]);
  assert.deepEqual((await new UsersEditor(r).list()).map(u => u.userName), ['Bea', 'Cy', 'zeta']);
  assert.deepEqual(r.queries.at(-1), ['users', { sort: [{ property: 'userName' }] }]);
});

test('rows: userName, shown name, active and the direct groups of the chosen classes; inactive says so in its note', async () => {
  const r = repo(ENTRIES, MEMBERSHIPS);
  const context = await UsersDirectory.contextOf(r, ['organizations', 'teams']);
  assert.deepEqual(UsersDirectory.rowOf(ANA, context), { id: 'ana', userName: 'ana.gil', name: 'Ana Gil', active: true, groups: ['Soporte', 'Club'] });
  assert.equal(UsersDirectory.noteOf(UsersDirectory.rowOf(ANA, context)), 'Ana Gil · Soporte, Club');
  assert.equal(UsersDirectory.rowOf(CY, context).active, false);
  assert.equal(UsersDirectory.noteOf(UsersDirectory.rowOf(CY, context)), 'Cy · inactivo');
  const onlyTeams = await UsersDirectory.contextOf(r, ['teams']);
  assert.deepEqual(UsersDirectory.rowOf(ANA, onlyTeams).groups, ['Soporte'], 'only the classes the screen offers');
});

test('the groups to choose: the chosen classes, by name, titled by class', async () => {
  const context = await UsersDirectory.contextOf(repo(ENTRIES, MEMBERSHIPS), ['organizations', 'teams']);
  const choices = UsersDirectory.choicesOf(context, UsersView.KIND_TITLES);
  assert.deepEqual(choices.map(c => [c.value, c.group]), [['admins', 'Organizaciones'], ['bea', 'Organizaciones'], ['club', 'Organizaciones'], ['support', 'Equipos']]);
});

test('effective groups: all the groups reached going up, in ONE membership query (memberDeep)', async () => {
  const r = repo(ENTRIES, MEMBERSHIPS);
  const context = await UsersDirectory.contextOf(r, ['organizations', 'teams']);
  r.queries.length = 0;
  assert.deepEqual(await UsersDirectory.effectiveGroups(r, 'ana', context), ['Administradores', 'Club', 'Soporte']);
  assert.deepEqual(r.queries, [['memberships', { filter: { memberDeep: 'ana' } }]]);
  assert.deepEqual(await UsersDirectory.effectiveGroups(r, 'cy', context), []);
  const onlyOrganizations = await UsersDirectory.contextOf(r, ['organizations']);
  assert.deepEqual(await UsersDirectory.effectiveGroups(r, 'ana', onlyOrganizations), ['Administradores', 'Club']);
});

test('create a new person with an account: it is a person and a user, and the name is required', async () => {
  const r = repo([]);
  const users = new UsersEditor(r);
  const made = await users.create({ name: 'Eva', familyName: 'Roca', userName: ' eva ', active: true });
  const stored = r.data.entries.find(e => e.id === made.id);
  assert.deepEqual([stored.roles, stored.userName, stored.active, stored.name], [['person', 'user'], 'eva', true, 'Eva']);
  await assert.rejects(users.create({ userName: 'sin.nombre' }), /Falta el nombre/);
  await assert.rejects(users.create({ name: 'Otra', userName: 'EVA' }), /Ya hay un usuario/);
  assert.equal(r.data.entries.length, 1, 'what is rejected is not saved');
});

test('create for a person that already exists: it gets the role and the account, and keeps what it had', async () => {
  const r = repo(ENTRIES, MEMBERSHIPS);
  const users = new UsersEditor(r);
  assert.deepEqual((await users.candidates()).map(c => c.value), ['bea']);
  const made = await users.create({ person: 'bea', userName: 'bea', active: false, name: 'ignored' });
  assert.equal(made.id, 'bea');
  assert.deepEqual(r.data.entries.find(e => e.id === 'bea'), { id: 'bea', roles: ['person', 'organization', 'user'], name: 'Bea', userName: 'bea', active: false });
  assert.equal(r.data.entries.length, ENTRIES.length, 'no new entry');
  assert.deepEqual(await users.candidates(), []);
  await assert.rejects(users.create({ person: 'bea', userName: 'bea2' }), /ya tiene cuenta/);
  await assert.rejects(users.create({ person: 'club', userName: 'club' }), /No hay ninguna persona/);
  const r2 = repo(ENTRIES);
  await assert.rejects(new UsersEditor(r2).create({ person: 'bea' }), /Falta el nombre de usuario/);
  assert.equal(r2.data.entries.find(e => e.id === 'bea').roles.includes('user'), false);
  await assert.rejects(new UsersEditor(r2).create({ person: 'bea', userName: 'ANA.GIL' }), /Ya hay un usuario/);
});

test('removing the account removes the role and its fields; the person and their groups stay, and nothing blocks it', async () => {
  const r = repo(ENTRIES, MEMBERSHIPS);
  const users = new UsersEditor(r);
  assert.deepEqual(await users.references('ana'), []);
  assert.deepEqual(await users.carried('ana'), []);
  await users.remove('ana');
  assert.deepEqual(r.data.entries.find(e => e.id === 'ana'), { id: 'ana', roles: ['person'], name: 'Ana', familyName: 'Gil' });
  assert.deepEqual(r.data.memberships, MEMBERSHIPS, 'her groups are the person\'s');
  assert.deepEqual((await users.list()).map(u => u.id), ['cy']);
  await assert.rejects(users.remove('bea'), /No hay ningún usuario/);
});

test('deactivating is active: false, not deleting', async () => {
  const r = repo(ENTRIES);
  await new UsersEditor(r).save('ana', { active: false });
  assert.equal(r.data.entries.find(e => e.id === 'ana').active, false);
  assert.deepEqual((await new UsersEditor(r).list()).map(u => u.id), ['ana', 'cy']);
});

test('the password goes to the port with the user and the password, once; and nothing else sees it', async () => {
  const r = repo(ENTRIES, MEMBERSHIPS);
  const before = JSON.stringify(r.data);
  const calls = [];
  const change = new PasswordChange({ set: async (...args) => { calls.push(args); } });
  assert.equal(await change.apply('ana', 'S3cret!pw', 'S3cret!pw'), null);
  assert.deepEqual(calls, [['ana', 'S3cret!pw']]);
  assert.equal(JSON.stringify(r.data), before, 'no repository was given, and the data are as they were');
  assert.equal(JSON.stringify(r.queries).includes('S3cret'), false);
});

test('the password is checked before the port: empty or different never reaches it', async () => {
  const calls = [];
  const change = new PasswordChange({ set: async (...args) => { calls.push(args); } });
  assert.equal(await change.apply('ana', '', ''), PasswordChange.MESSAGES.empty);
  assert.equal(await change.apply('ana', 'one', 'two'), PasswordChange.MESSAGES.different);
  assert.deepEqual(calls, []);
});

test('the message of the port is what is shown when it rejects, and the password is not in it', async () => {
  const change = new PasswordChange({ set: async () => { throw new Error('Demasiado corta'); } });
  assert.equal(await change.apply('ana', 'abc', 'abc'), 'Demasiado corta');
  const mute = new PasswordChange({ set: async () => { throw new Error(''); } });
  assert.equal(await mute.apply('ana', 'abc', 'abc'), PasswordChange.MESSAGES.failed);
});

test('the account fields of the screen are data: the user name, active (true for a new one) and the name of the person', () => {
  assert.deepEqual(UsersView.FIELDS.map(f => f.key), ['userName', 'active', 'name', 'familyName']);
  const active = UsersView.FIELDS.find(f => f.key === 'active');
  assert.equal(active.valueFrom(null), true);
  assert.equal(active.valueFrom({ active: false }), false);
  assert.equal(active.valueFrom({}), true);
});
