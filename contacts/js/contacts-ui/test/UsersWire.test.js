import test from 'node:test';
import assert from 'node:assert/strict';
import { ListStore } from 'pimpinela-core/ListStore.js';
import { Wire } from 'pimpinela-core/Wire.js';
import { WireStore } from 'pimpinela-core/WireStore.js';
import { WireRepository } from '../../contacts/WireRepository.js';
import { MembershipEditor } from '../../contacts/MembershipEditor.js';
import { ENTRY_CONDITIONS, MEMBERSHIP_CONDITIONS, ENTRY_SORTS, MEMBERSHIP_SORTS } from '../../contacts/Conditions.js';
import { UsersEditor } from '../UsersEditor.js';
import { UsersDirectory } from '../UsersDirectory.js';
import { PasswordChange } from '../PasswordChange.js';
import { UsersView } from '../UsersView.js';

const CAPABILITY = 'urn:pimpinela:contacts';

/** The editors over the wire: a repository of wire stores, and the server in this process, on two lists. `seen` keeps the requests that crossed */
const wired = (entries, memberships = []) => {
  const lists = { entries: ListStore.memory(entries), memberships: ListStore.memory(memberships) };
  const stores = {
    entries: new ListStore({ list: lists.entries, conditions: ENTRY_CONDITIONS, sorts: ENTRY_SORTS }),
    memberships: new ListStore({ list: lists.memberships, conditions: MEMBERSHIP_CONDITIONS, sorts: MEMBERSHIP_SORTS })
  };
  const seen = [];
  const local = Wire.local(stores, [CAPABILITY]);
  const send = async request => { seen.push(request); return local(request); };
  const repo = new WireRepository(Object.fromEntries(Object.keys(stores).map(kind => [kind, new WireStore({ send, kind, capability: CAPABILITY })])));
  return { repo, seen, read: async kind => lists[kind].read() };
};

const ANA = { id: 'ana', roles: ['person', 'user'], name: 'Ana', familyName: 'Gil', userName: 'ana.gil' };
const BEA = { id: 'bea', roles: ['person', 'organization'], name: 'Bea' };
const CY = { id: 'cy', roles: ['person', 'user'], name: 'Cy', userName: 'Cy', active: false };
const ADMINS = { id: 'admins', roles: ['organization'], name: 'Administradores' };
const SUPPORT = { id: 'support', roles: ['team'], name: 'Soporte' };
const CLUB = { id: 'club', roles: ['organization'], name: 'Club' };
const ENTRIES = [ANA, BEA, CY, ADMINS, SUPPORT, CLUB];
const MEMBERSHIPS = [
  { id: 'm1', member: 'ana', memberOf: 'support' }, { id: 'm2', member: 'support', memberOf: 'admins' }, { id: 'm4', member: 'ana', memberOf: 'club' }
];

test('the repository gives the two wire types as they are and each class as a part of the entries, the same one each time', () => {
  const { repo } = wired(ENTRIES);
  assert.ok(repo.storeOf('entries') instanceof WireStore);
  assert.ok(repo.storeOf('memberships') instanceof WireStore);
  assert.equal(repo.storeOf('users'), repo.storeOf('users'));
  assert.notEqual(repo.storeOf('users'), repo.storeOf('persons'));
  assert.throws(() => repo.storeOf('nothing'), /No hay ningún almacén nothing/);
});

test('the list comes sorted by userName by the server, and only the accounts', async () => {
  const { repo } = wired([{ ...ANA, userName: 'zeta' }, CY, { ...BEA, roles: ['person', 'user'], userName: 'Bea' }, SUPPORT]);
  assert.deepEqual((await new UsersEditor(repo).list()).map(user => user.userName), ['Bea', 'Cy', 'zeta']);
});

test('the rows, the groups to choose and the effective groups (one memberDeep query) come the same over the wire', async () => {
  const { repo, seen } = wired(ENTRIES, MEMBERSHIPS);
  const context = await UsersDirectory.contextOf(repo, ['organizations', 'teams']);
  assert.deepEqual(UsersDirectory.rowOf(ANA, context), { id: 'ana', userName: 'ana.gil', name: 'Ana Gil', active: true, groups: ['Soporte', 'Club'] });
  assert.deepEqual(UsersDirectory.choicesOf(context, UsersView.KIND_TITLES).map(choice => [choice.value, choice.group]),
    [['admins', 'Organizaciones'], ['bea', 'Organizaciones'], ['club', 'Organizaciones'], ['support', 'Equipos']]);
  seen.length = 0;
  assert.deepEqual(await UsersDirectory.effectiveGroups(repo, 'ana', context), ['Administradores', 'Club', 'Soporte']);
  assert.deepEqual(seen.flatMap(request => request.methodCalls.map(([name, args]) => [name, args])).filter(([name]) => name.endsWith('/query')),
    [['memberships/query', { filter: { memberDeep: 'ana' } }]]);
});

test('create a new person with an account: it is a person and a user; a repeated user name is refused and nothing is saved', async () => {
  const { repo, read } = wired([]);
  const users = new UsersEditor(repo);
  const made = await users.create({ name: 'Eva', familyName: 'Roca', userName: ' eva ', active: true });
  const stored = (await read('entries')).find(entry => entry.id === made.id);
  assert.deepEqual([stored.roles, stored.userName, stored.active, stored.name], [['person', 'user'], 'eva', true, 'Eva']);
  await assert.rejects(users.create({ userName: 'sin.nombre' }), /Falta el nombre/);
  await assert.rejects(users.create({ name: 'Otra', userName: 'EVA' }), /Ya hay un usuario/);
  assert.equal((await read('entries')).length, 1);
});

test('give the account to a person that already exists: it gets the role and keeps what it had', async () => {
  const { repo, read } = wired(ENTRIES, MEMBERSHIPS);
  const users = new UsersEditor(repo);
  assert.deepEqual((await users.candidates()).map(candidate => candidate.value), ['bea']);
  assert.equal((await users.create({ person: 'bea', userName: 'bea', active: false, name: 'ignored' })).id, 'bea');
  assert.deepEqual((await read('entries')).find(entry => entry.id === 'bea'), { id: 'bea', roles: ['person', 'organization', 'user'], name: 'Bea', userName: 'bea', active: false });
  assert.equal((await read('entries')).length, ENTRIES.length);
  assert.deepEqual(await users.candidates(), []);
  await assert.rejects(users.create({ person: 'bea', userName: 'bea2' }), /ya tiene cuenta/);
  await assert.rejects(users.create({ person: 'club', userName: 'club' }), /No hay ninguna persona/);
});

test('change a user, deactivate it (active: false, not deleting) and the user name stays unique', async () => {
  const { repo, read } = wired(ENTRIES);
  const users = new UsersEditor(repo);
  await users.save('ana', { active: false });
  await users.save('cy', { name: 'Cyrano' });
  assert.deepEqual((await read('entries')).filter(entry => ['ana', 'cy'].includes(entry.id)).map(entry => [entry.id, entry.active, entry.name]), [['ana', false, 'Ana'], ['cy', false, 'Cyrano']]);
  assert.deepEqual((await users.list()).map(user => user.id), ['ana', 'cy']);
  await assert.rejects(users.save('cy', { userName: 'ANA.GIL' }), /Ya hay un usuario/);
});

test('removing the account removes the role and its fields; the person and their groups stay', async () => {
  const { repo, read } = wired(ENTRIES, MEMBERSHIPS);
  const users = new UsersEditor(repo);
  await users.remove('ana');
  assert.deepEqual((await read('entries')).find(entry => entry.id === 'ana'), { id: 'ana', roles: ['person'], name: 'Ana', familyName: 'Gil' });
  assert.deepEqual(await read('memberships'), MEMBERSHIPS);
  assert.deepEqual((await users.list()).map(user => user.id), ['cy']);
  await assert.rejects(users.remove('bea'), /No hay ningún usuario/);
});

test('put a user in a group and take them out of it, as the screen does', async () => {
  const { repo, read } = wired(ENTRIES, MEMBERSHIPS);
  const groups = new MembershipEditor(repo, undefined, { groups: ['organizations', 'teams'] });
  const made = await groups.create({ member: 'cy', memberOf: 'admins' });
  assert.deepEqual((await read('memberships')).filter(m => m.member === 'cy').map(m => [m.memberOf, m.position]), [['admins', 1]]);
  assert.deepEqual((await groups.list()).filter(m => m.member === 'cy').map(m => m.id), [made.id]);
  await assert.rejects(groups.create({ member: 'cy', memberOf: 'nobody' }), /Falta la organizacion o el equipo/);
  await groups.remove(made.id);
  assert.deepEqual((await read('memberships')).filter(m => m.member === 'cy'), []);
});

test('the password goes to the port and not over the wire: no request the editors made has it', async () => {
  const { repo, seen } = wired(ENTRIES, MEMBERSHIPS);
  const calls = [];
  assert.equal(await new PasswordChange({ set: async (...args) => { calls.push(args); } }).apply('ana', 'S3cret!pw', 'S3cret!pw'), null);
  assert.deepEqual(calls, [['ana', 'S3cret!pw']]);
  await new UsersEditor(repo).list();
  assert.equal(JSON.stringify(seen).includes('S3cret'), false);
});
