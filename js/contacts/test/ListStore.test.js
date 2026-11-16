import test from 'node:test';
import assert from 'node:assert/strict';
import { ListStore } from '../ListStore.js';
import { StoreError } from '../StoreError.js';
import { Patch } from '../Patch.js';
import { Filter } from '../Filter.js';
import { ENTRY_CONDITIONS, MEMBERSHIP_CONDITIONS, ENTRY_SORTS, MEMBERSHIP_SORTS } from '../Conditions.js';
import { Journal } from '../Journal.js';

const ENTRIES = [
  { id: 'club', roles: ['organization'], name: 'C.D. Pinar', telephone: [{ value: '600 111 222', type: 'oficina' }], sources: [{ provider: 'odoo', ref: '373' }] },
  { id: 'alevin', roles: ['team'], name: 'Alevín', familyName: 'C' },
  { id: 'campo', roles: ['site'], name: 'Campo del Pinar', lat: 41.5, lon: 2.1, address: { addressLocality: 'Sabadell', postalCode: '08201' } },
  { id: 'ana', roles: ['person', 'site'], name: 'Ana', familyName: 'Peña', email: [{ value: 'ana@example.org', type: 'work' }], lat: 41.6, lon: 2.1, sources: [{ provider: 'odoo', ref: '9' }, { provider: 'survey' }] }
];
const store = (items = ENTRIES, options = {}) => new ListStore({ list: ListStore.memory(items), conditions: ENTRY_CONDITIONS, sorts: ENTRY_SORTS, journal: new Journal({ token: 't' }), ...options });
const fails = type => error => error instanceof StoreError && error.type === type;

test('get: by id in the order asked, whole or only some properties, and what is not there in notFound; with no ids, all', async () => {
  const s = store();
  const { state, list, notFound } = await s.get({ ids: ['ana', 'nadie', 'club'], properties: ['name', 'lat'] });
  assert.equal(state, 't:0');
  assert.deepEqual(list, [{ id: 'ana', name: 'Ana', lat: 41.6 }, { id: 'club', name: 'C.D. Pinar' }]);
  assert.deepEqual(notFound, ['nadie']);
  assert.deepEqual((await s.get()).list, ENTRIES);

  // what it gives is a copy
  (await s.get({ ids: ['club'] })).list[0].name = 'otro';
  assert.equal((await s.get({ ids: ['club'] })).list[0].name, 'C.D. Pinar');
});

test('query: conditions of one filter all have to hold, and AND, OR and NOT join them; the ids, as stored', async () => {
  const s = store();
  const ids = async filter => (await s.query({ filter })).ids;
  assert.deepEqual(await ids(null), ['club', 'alevin', 'campo', 'ana']);
  assert.deepEqual(await ids({}), ['club', 'alevin', 'campo', 'ana']);
  assert.deepEqual(await ids({ role: 'site' }), ['campo', 'ana']);
  assert.deepEqual(await ids({ role: 'site', text: 'pinar' }), ['campo']);
  assert.deepEqual(await ids({ operator: 'OR', conditions: [{ role: 'team' }, { uid: 'ana' }] }), ['alevin', 'ana']);
  assert.deepEqual(await ids({ operator: 'NOT', conditions: [{ role: 'site' }, { role: 'team' }] }), ['club']);
  assert.deepEqual(await ids({ operator: 'AND', conditions: [{ role: 'site' }, { operator: 'NOT', conditions: [{ role: 'person' }] }] }), ['campo']);
});

test('query: the conditions of JMAP for Contacts mean the same here, without case or accents and with every word', async () => {
  const s = store();
  const ids = async filter => (await s.query({ filter })).ids;
  // a club is an organization and a team is a group
  assert.deepEqual(await ids({ kind: 'org' }), ['club']);
  assert.deepEqual(await ids({ kind: 'group' }), ['alevin']);
  assert.deepEqual(await ids({ kind: 'individual' }), ['ana']);
  assert.deepEqual(await ids({ kind: 'location' }), ['campo', 'ana']);
  assert.deepEqual(await ids({ name: 'PENA ana' }), ['ana']);
  assert.deepEqual(await ids({ name: 'ana pinar' }), []);
  assert.deepEqual(await ids({ text: 'sabadell' }), ['campo']);
  assert.deepEqual(await ids({ text: '600' }), ['club']);
  assert.deepEqual(await ids({ email: 'example.org' }), ['ana']);
  assert.deepEqual(await ids({ phone: 'oficina' }), ['club'], 'the label counts too');
  assert.deepEqual(await ids({ address: '08201' }), ['campo']);
});

test('query: what the standard does not have: the id in another system, and what is near', async () => {
  const s = store();
  const ids = async filter => (await s.query({ filter })).ids;
  assert.deepEqual(await ids({ source: { provider: 'odoo', ref: 373 } }), ['club']);
  assert.deepEqual(await ids({ source: { provider: 'odoo' } }), ['club', 'ana']);
  assert.deepEqual(await ids({ source: { provider: 'survey' } }), ['ana']);
  assert.deepEqual(await ids({ near: { lat: 41.5, lon: 2.1, meters: 500 } }), ['campo']);
  assert.deepEqual(await ids({ near: { lat: 41.5, lon: 2.1, meters: 20000 } }), ['campo', 'ana']);
});

test('query: a condition or an operator it does not know is said, not ignored', async () => {
  const s = store();
  await assert.rejects(s.query({ filter: { hasMember: 'ana' } }), fails('unsupportedFilter'));
  await assert.rejects(s.query({ filter: { operator: 'XOR', conditions: [] } }), fails('unsupportedFilter'));
  await assert.rejects(s.query({ filter: { operator: 'AND', conditions: [{ role: 'site' }, { nope: 1 }] } }), fails('unsupportedFilter'));
  await assert.rejects(s.query({ sort: [{ by: 'name' }] }), fails('unsupportedSort'));
  await assert.rejects(s.query({ sort: [{ property: 'telephone' }] }), fails('unsupportedSort'));
  await assert.rejects(store(ENTRIES, { sorts: [] }).query({ sort: [{ property: 'name' }] }), fails('unsupportedSort'), 'without sorts nothing is sortable');
  await assert.rejects(s.query({ limit: -1 }), fails('invalidArguments'));
});

test('query: sorted, in pieces, from an anchor, and how many there are in all', async () => {
  const s = store();
  const byName = [{ property: 'name' }];
  assert.deepEqual((await s.query({ sort: byName })).ids, ['alevin', 'ana', 'club', 'campo']);
  assert.deepEqual((await s.query({ sort: [{ property: 'name', isAscending: false }] })).ids, ['campo', 'club', 'ana', 'alevin']);
  // what does not say the field goes last, either way round is not asked of it
  assert.deepEqual((await s.query({ sort: [{ property: 'lat' }, { property: 'name' }] })).ids, ['campo', 'ana', 'alevin', 'club']);

  assert.deepEqual(await s.query({ sort: byName, position: 1, limit: 2, calculateTotal: true }),
    { queryState: 't:0', canCalculateChanges: false, position: 1, ids: ['ana', 'club'], total: 4 });
  assert.deepEqual((await s.query({ sort: byName, position: -1 })).ids, ['campo']);
  assert.deepEqual((await s.query({ sort: byName, position: 9 })).ids, []);
  assert.deepEqual((await s.query({ sort: byName, anchor: 'club', anchorOffset: -1, limit: 2 })).ids, ['ana', 'club']);
  await assert.rejects(s.query({ anchor: 'nadie' }), fails('anchorNotFound'));
});

test('set: creates with its own id or the one given, changes field by field and removes; each object on its own', async () => {
  const s = store();
  const r = await s.set({
    create: { a: { roles: ['person'], name: 'Luis' }, b: { id: 'club', name: 'repetido' }, c: { id: 'bea', name: 'Bea' } },
    update: {
      ana: { familyName: null, 'email/0/value': 'ana@pinar.example', 'address': { addressLocality: 'Terrassa' } },
      campo: { 'address/postalCode': '08202', 'address/streetAddress': 'Camí 1' },
      nadie: { name: 'x' },
      club: { 'telephone/3/value': '1' },
      alevin: { id: 'otro' }   // it is also destroyed: willDestroy, not the patch's own error
    },
    destroy: ['alevin', 'fantasma']
  });

  assert.equal(r.oldState, 't:0');
  assert.match(r.created.a.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(r.created.c, { id: 'bea' });
  assert.deepEqual(r.notCreated, { b: { type: 'invalidProperties', properties: ['id'] } });
  assert.deepEqual(r.updated, { ana: null, campo: null });
  assert.deepEqual(Object.fromEntries(Object.entries(r.notUpdated).map(([id, e]) => [id, e.type])), { nadie: 'notFound', club: 'invalidPatch', alevin: 'willDestroy' });
  assert.deepEqual(r.destroyed, ['alevin']);
  assert.deepEqual(r.notDestroyed, { fantasma: { type: 'notFound' } });
  assert.equal(r.newState, 't:5');

  const { list } = await s.get({ ids: ['ana', 'campo', 'club', r.created.a.id] });
  const { familyName, ...ana } = ENTRIES[3];
  assert.deepEqual(list[0], { ...ana, email: [{ value: 'ana@pinar.example', type: 'work' }], address: { addressLocality: 'Terrassa' } });
  assert.deepEqual(list[1].address, { addressLocality: 'Sabadell', postalCode: '08202', streetAddress: 'Camí 1' });
  assert.deepEqual(list[2], ENTRIES[0], 'the one whose patch was wrong is as it was');
  assert.deepEqual(list[3], { id: r.created.a.id, roles: ['person'], name: 'Luis' });
  assert.deepEqual((await s.query()).ids, ['club', 'campo', 'ana', r.created.a.id, 'bea']);
});

test('set: only if the list is still in that state; and a check says which properties are wrong', async () => {
  const s = store(ENTRIES, { check: object => (object.name ? [] : ['name']) });
  const { state } = await s.get({ ids: [] });
  await s.set({ update: { club: { name: 'C.D. Pinar 2' } } });
  await assert.rejects(s.set({ ifInState: state, update: { club: { name: 'tarde' } } }), fails('stateMismatch'));
  assert.equal((await s.get({ ids: ['club'] })).list[0].name, 'C.D. Pinar 2');

  const r = await s.set({ ifInState: s.state, create: { x: { roles: ['site'] } }, update: { ana: { name: null } } });
  assert.deepEqual(r.notCreated.x, { type: 'invalidProperties', properties: ['name'] });
  assert.deepEqual(r.notUpdated.ana, { type: 'invalidProperties', properties: ['name'] });
  assert.equal(r.newState, r.oldState, 'nothing changed, so the state is the same');
});

test('changes: each id once, by how it was and how it is; in pieces with maxChanges; and a state of another time cannot be told', async () => {
  const s = store();
  const start = s.state;
  const { created } = await s.set({ create: { a: { name: 'Uno' }, b: { name: 'Dos' } }, update: { club: { name: 'X' } } });
  await s.set({ update: { club: { name: 'Y' }, [created.a.id]: { name: 'Uno bis' } }, destroy: [created.b.id, 'campo'] });

  const all = await s.changes({ sinceState: start });
  assert.deepEqual({ ...all, created: all.created, updated: all.updated }, {
    oldState: 't:0', newState: 't:7', hasMoreChanges: false, created: [created.a.id], updated: ['club'], destroyed: ['campo']
  }, 'what was created and removed in between is not there');
  assert.deepEqual(await s.changes({ sinceState: s.state }), { oldState: 't:7', newState: 't:7', hasMoreChanges: false, created: [], updated: [], destroyed: [] });

  const first = await s.changes({ sinceState: start, maxChanges: 2 });
  assert.equal(first.hasMoreChanges, true);
  const rest = await s.changes({ sinceState: first.newState });
  assert.equal(rest.hasMoreChanges, false);
  assert.equal(rest.newState, 't:7');

  await assert.rejects(s.changes({ sinceState: 'otro:0' }), fails('cannotCalculateChanges'));
  await assert.rejects(s.changes({ sinceState: 't:99' }), fails('cannotCalculateChanges'));
  await assert.rejects(s.changes({ sinceState: start, maxChanges: 0 }), fails('invalidArguments'));
});

test('changes: with something that tells what changes in the list, it counts what others write too, and its own only once', async () => {
  const feed = new EventTarget();
  const list = ListStore.memory(ENTRIES);
  // the list tells, as Repository does with ChangeFeed
  const telling = { read: list.read, update: async change => {
    const before = await list.read();
    await list.update(change);
    const after = await list.read();
    const ids = items => new Map(items.map(i => [i.id, JSON.stringify(i)]));
    const [old, now] = [ids(before), ids(after)];
    feed.dispatchEvent(new CustomEvent('change', { detail: { collection: 'entries',
      added: [...now.keys()].filter(id => !old.has(id)), changed: [...now.keys()].filter(id => old.has(id) && old.get(id) !== now.get(id)), removed: [...old.keys()].filter(id => !now.has(id)) } }));
  } };
  const journal = new Journal({ told: { feed, collection: 'entries' }, token: 't' });
  const s = new ListStore({ list: telling, journal });
  const other = new ListStore({ list: telling, journal });

  await s.set({ update: { club: { name: 'X' } } });
  assert.equal(s.state, 't:1');
  await telling.update(items => items.filter(i => i.id !== 'campo'));
  feed.dispatchEvent(new CustomEvent('change', { detail: { collection: 'memberships', added: ['m1'], changed: [], removed: [] } }));
  assert.deepEqual(await s.changes({ sinceState: 't:0' }), { oldState: 't:0', newState: 't:2', hasMoreChanges: false, created: [], updated: ['club'], destroyed: ['campo'] });
  // another store over the same list, with the same journal, is in the same state
  assert.equal(other.state, 't:2');
  await assert.rejects(other.set({ ifInState: 't:1', destroy: ['ana'] }), fails('stateMismatch'));
});

test('memberships are one more type, with the same verbs: who is in a group, where someone is, with what role', async () => {
  const s = new ListStore({ conditions: MEMBERSHIP_CONDITIONS, sorts: MEMBERSHIP_SORTS, list: ListStore.memory([
    { id: 'm1', member: 'ana', memberOf: 'alevin', roleName: 'coach', position: 2 },
    { id: 'm2', member: 'luis', memberOf: 'alevin', position: 1 },
    { id: 'm3', member: 'alevin', memberOf: 'club' }
  ]) });
  assert.deepEqual((await s.query({ filter: { memberOf: 'alevin' }, sort: [{ property: 'position' }] })).ids, ['m2', 'm1']);
  assert.deepEqual((await s.query({ filter: { member: 'ana' } })).ids, ['m1']);
  assert.deepEqual((await s.query({ filter: { memberOf: 'alevin', roleName: 'coach' } })).ids, ['m1']);
});

test('Patch: paths into objects and into an item of a list that is there; null removes; and what cannot be done changes nothing', () => {
  const object = { a: { b: 1, 'c/d': 2 }, list: [{ v: 1 }, { v: 2 }] };
  assert.deepEqual(Patch.apply(object, { 'a/b': null, 'a/c~1d': 3, 'list/1/v': 9, e: [1] }), { a: { 'c/d': 3 }, list: [{ v: 1 }, { v: 9 }], e: [1] });
  assert.deepEqual(object, { a: { b: 1, 'c/d': 2 }, list: [{ v: 1 }, { v: 2 }] }, 'the original is not touched');
  for (const patch of [{ 'x/y': 1 }, { 'list/2': {} }, { 'list/-': {} }, { 'list/0': null }, { a: {}, 'a/b': 2 }, { 'a/b/c': 1 }]) {
    assert.throws(() => Patch.apply(object, patch), fails('invalidPatch'), JSON.stringify(patch));
  }
});

test('Filter.hasText: every word, in any order, without case or accents', () => {
  assert.equal(Filter.hasText(['C.D. Peña', undefined, 7, { x: 'no' }], 'pena 7'), true);
  assert.equal(Filter.hasText(['C.D. Peña'], 'peña club'), false);
  assert.equal(Filter.hasText(['algo'], ''), true);
});

test('MasterStore and ViewStore: any repository that reads and writes whole masters can be asked, and a part of a store is a store', async () => {
  const { MasterStore } = await import('../MasterStore.js');
  const { ViewStore } = await import('../ViewStore.js');
  let entries = structuredClone(ENTRIES);
  const repo = { getMaster: async () => structuredClone(entries), updateMaster: async (kind, change) => { entries = (await change(structuredClone(entries))) ?? entries; } };
  const all = MasterStore.of(repo, 'entries');
  assert.deepEqual((await all.query({ filter: { kind: 'org' } })).ids, ['club']);
  assert.deepEqual(Object.keys(MasterStore.conditionsOf('memberships')), ['member', 'memberOf', 'roleName', 'memberDeep', 'memberOfDeep']);
  assert.deepEqual(Object.keys(MasterStore.conditionsOf('competitions')), ['uid']);

  const sites = new ViewStore({ store: all, filter: { role: 'site' }, conditions: ENTRY_CONDITIONS });
  assert.deepEqual((await sites.query({ filter: { name: 'ana' } })).ids, ['ana']);
  assert.deepEqual((await sites.get({ ids: ['club', 'campo'] })).notFound, ['club']);
  const r = await sites.set({ update: { club: { name: 'no' }, campo: { name: 'Campo 2' } } });
  assert.deepEqual([Object.keys(r.updated), r.notUpdated.club.type], [['campo'], 'notFound']);
  assert.equal(entries.find(e => e.id === 'club').name, 'C.D. Pinar');
  assert.equal(entries.find(e => e.id === 'campo').name, 'Campo 2');
});
