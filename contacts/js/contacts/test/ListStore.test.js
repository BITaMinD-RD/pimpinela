import test from 'node:test';
import assert from 'node:assert/strict';
import { ListStore } from 'pimpinela-core/ListStore.js';
import { ViewStore } from 'pimpinela-core/ViewStore.js';
import { Journal } from 'pimpinela-core/Journal.js';
import { ENTRY_CONDITIONS, MEMBERSHIP_CONDITIONS, ENTRY_SORTS, MEMBERSHIP_SORTS } from '../Conditions.js';

const ENTRIES = [
  { id: 'acme', roles: ['organization'], name: 'Cabin Ltd', telephone: [{ value: '600 111 222', type: 'oficina' }], sources: [{ provider: 'odoo', ref: '373' }] },
  { id: 'accounts', roles: ['team'], name: 'Accounts', familyName: 'C' },
  { id: 'depot', roles: ['site'], name: 'Cabin Yard', lat: 41.5, lon: 2.1, address: { addressLocality: 'Riverton', postalCode: '08201' } },
  { id: 'ana', roles: ['person', 'site'], name: 'Ana', familyName: 'Peña', email: [{ value: 'ana@example.org', type: 'work' }], lat: 41.6, lon: 2.1, sources: [{ provider: 'odoo', ref: '9' }, { provider: 'survey' }] }
];
const store = (items = ENTRIES, options = {}) => new ListStore({ list: ListStore.memory(items), conditions: ENTRY_CONDITIONS, sorts: ENTRY_SORTS, journal: new Journal({ token: 't' }), ...options });

test('query: the conditions of JMAP for Contacts mean the same here, without case or accents and with every word', async () => {
  const s = store();
  const ids = async filter => (await s.query({ filter })).ids;
  // a company is an organization and a team is a group
  assert.deepEqual(await ids({ kind: 'org' }), ['acme']);
  assert.deepEqual(await ids({ kind: 'group' }), ['accounts']);
  assert.deepEqual(await ids({ kind: 'individual' }), ['ana']);
  assert.deepEqual(await ids({ kind: 'location' }), ['depot', 'ana']);
  assert.deepEqual(await ids({ name: 'PENA ana' }), ['ana']);
  assert.deepEqual(await ids({ name: 'ana yard' }), []);
  assert.deepEqual(await ids({ text: 'riverton' }), ['depot']);
  assert.deepEqual(await ids({ text: '600' }), ['acme']);
  assert.deepEqual(await ids({ email: 'example.org' }), ['ana']);
  assert.deepEqual(await ids({ phone: 'oficina' }), ['acme'], 'the label counts too');
  assert.deepEqual(await ids({ address: '08201' }), ['depot']);
});

test('query: what the standard does not have: the id in another system, and what is near', async () => {
  const s = store();
  const ids = async filter => (await s.query({ filter })).ids;
  assert.deepEqual(await ids({ source: { provider: 'odoo', ref: 373 } }), ['acme']);
  assert.deepEqual(await ids({ source: { provider: 'odoo' } }), ['acme', 'ana']);
  assert.deepEqual(await ids({ source: { provider: 'survey' } }), ['ana']);
  assert.deepEqual(await ids({ near: { lat: 41.5, lon: 2.1, meters: 500 } }), ['depot']);
  assert.deepEqual(await ids({ near: { lat: 41.5, lon: 2.1, meters: 20000 } }), ['depot', 'ana']);
});

test('memberships are one more type, with the same verbs: who is in a group, where someone is, with what role', async () => {
  const s = new ListStore({ conditions: MEMBERSHIP_CONDITIONS, sorts: MEMBERSHIP_SORTS, list: ListStore.memory([
    { id: 'm1', member: 'ana', memberOf: 'accounts', roleName: 'advisor', position: 2 },
    { id: 'm2', member: 'luis', memberOf: 'accounts', position: 1 },
    { id: 'm3', member: 'accounts', memberOf: 'acme' }
  ]) });
  assert.deepEqual((await s.query({ filter: { memberOf: 'accounts' }, sort: [{ property: 'position' }] })).ids, ['m2', 'm1']);
  assert.deepEqual((await s.query({ filter: { member: 'ana' } })).ids, ['m1']);
  assert.deepEqual((await s.query({ filter: { memberOf: 'accounts', roleName: 'advisor' } })).ids, ['m1']);
});

test('MasterStore and ViewStore: any repository that reads and writes whole masters can be asked, and a part of a store is a store', async () => {
  const { MasterStore } = await import('../MasterStore.js');
  let entries = structuredClone(ENTRIES);
  const repo = { getMaster: async () => structuredClone(entries), updateMaster: async (kind, change) => { entries = (await change(structuredClone(entries))) ?? entries; } };
  const all = MasterStore.of(repo, 'entries');
  assert.deepEqual((await all.query({ filter: { kind: 'org' } })).ids, ['acme']);
  assert.deepEqual(Object.keys(MasterStore.conditionsOf('memberships')), ['member', 'memberOf', 'roleName', 'memberDeep', 'memberOfDeep']);
  assert.deepEqual(Object.keys(MasterStore.conditionsOf('competitions')), ['uid']);

  const sites = new ViewStore({ store: all, filter: { role: 'site' }, conditions: ENTRY_CONDITIONS });
  assert.deepEqual((await sites.query({ filter: { name: 'ana' } })).ids, ['ana']);
  assert.deepEqual((await sites.get({ ids: ['acme', 'depot'] })).notFound, ['acme']);
  const r = await sites.set({ update: { acme: { name: 'no' }, depot: { name: 'Cabin Yard 2' } } });
  assert.deepEqual([Object.keys(r.updated), r.notUpdated.acme.type], [['depot'], 'notFound']);
  assert.equal(entries.find(e => e.id === 'acme').name, 'Cabin Ltd');
  assert.equal(entries.find(e => e.id === 'depot').name, 'Cabin Yard 2');
});
