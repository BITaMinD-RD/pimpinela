import test from 'node:test';
import assert from 'node:assert/strict';
import { ListStore } from '../ListStore.js';
import { ViewStore } from '../ViewStore.js';
import { StoreError } from '../StoreError.js';
import { Patch } from '../Patch.js';
import { Filter } from '../Filter.js';
import { Journal } from '../Journal.js';

// Any things will do: these tests are about the store, not about what a package keeps in it, so the conditions are the few it needs
const ENTRIES = [
  { id: 'acme', roles: ['organization'], name: 'Cabin Ltd', telephone: [{ value: '600 111 222', type: 'oficina' }], sources: [{ provider: 'odoo', ref: '373' }] },
  { id: 'accounts', roles: ['team'], name: 'Accounts', familyName: 'C' },
  { id: 'depot', roles: ['site'], name: 'Cabin Yard', lat: 41.5, lon: 2.1, address: { addressLocality: 'Riverton', postalCode: '08201' } },
  { id: 'ana', roles: ['person', 'site'], name: 'Ana', familyName: 'Peña', email: [{ value: 'ana@example.org', type: 'work' }], lat: 41.6, lon: 2.1, sources: [{ provider: 'odoo', ref: '9' }, { provider: 'survey' }] }
];
const CONDITIONS = {
  uid: (item, id) => item.id === id,
  role: (item, role) => (item.roles ?? []).includes(role),
  name: (item, query) => Filter.hasText([item.name, item.familyName], query),
  text: (item, query) => Filter.hasText([item.name, item.familyName, ...Object.values(item.address ?? {})], query)
};
const SORTS = ['name', 'lat'];
const store = (items = ENTRIES, options = {}) => new ListStore({ list: ListStore.memory(items), conditions: CONDITIONS, sorts: SORTS, journal: new Journal({ token: 't' }), ...options });
const fails = type => error => error instanceof StoreError && error.type === type;

test('get: by id in the order asked, whole or only some properties, and what is not there in notFound; with no ids, all', async () => {
  const s = store();
  const { state, list, notFound } = await s.get({ ids: ['ana', 'nadie', 'acme'], properties: ['name', 'lat'] });
  assert.equal(state, await s.getState());
  assert.deepEqual(list, [{ id: 'ana', name: 'Ana', lat: 41.6 }, { id: 'acme', name: 'Cabin Ltd' }]);
  assert.deepEqual(notFound, ['nadie']);
  assert.deepEqual((await s.get()).list, ENTRIES);

  // what it gives is a copy
  (await s.get({ ids: ['acme'] })).list[0].name = 'otro';
  assert.equal((await s.get({ ids: ['acme'] })).list[0].name, 'Cabin Ltd');
});

test('query: conditions of one filter all have to hold, and AND, OR and NOT join them; the ids, as stored', async () => {
  const s = store();
  const ids = async filter => (await s.query({ filter })).ids;
  assert.deepEqual(await ids(null), ['acme', 'accounts', 'depot', 'ana']);
  assert.deepEqual(await ids({}), ['acme', 'accounts', 'depot', 'ana']);
  assert.deepEqual(await ids({ role: 'site' }), ['depot', 'ana']);
  assert.deepEqual(await ids({ role: 'site', text: 'yard' }), ['depot']);
  assert.deepEqual(await ids({ operator: 'OR', conditions: [{ role: 'team' }, { uid: 'ana' }] }), ['accounts', 'ana']);
  assert.deepEqual(await ids({ operator: 'NOT', conditions: [{ role: 'site' }, { role: 'team' }] }), ['acme']);
  assert.deepEqual(await ids({ operator: 'AND', conditions: [{ role: 'site' }, { operator: 'NOT', conditions: [{ role: 'person' }] }] }), ['depot']);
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
  assert.deepEqual((await s.query({ sort: byName })).ids, ['accounts', 'ana', 'acme', 'depot']);
  assert.deepEqual((await s.query({ sort: [{ property: 'name', isAscending: false }] })).ids, ['depot', 'acme', 'ana', 'accounts']);
  // what does not say the field goes last, either way round is not asked of it
  assert.deepEqual((await s.query({ sort: [{ property: 'lat' }, { property: 'name' }] })).ids, ['depot', 'ana', 'accounts', 'acme']);

  assert.deepEqual(await s.query({ sort: byName, position: 1, limit: 2, calculateTotal: true }),
    { queryState: await s.getState(), canCalculateChanges: false, position: 1, ids: ['ana', 'acme'], total: 4 });
  assert.deepEqual((await s.query({ sort: byName, position: -1 })).ids, ['depot']);
  assert.deepEqual((await s.query({ sort: byName, position: 9 })).ids, []);
  assert.deepEqual((await s.query({ sort: byName, anchor: 'acme', anchorOffset: -1, limit: 2 })).ids, ['ana', 'acme']);
  await assert.rejects(s.query({ anchor: 'nadie' }), fails('anchorNotFound'));
});

test('set: creates with its own id or the one given, changes field by field and removes; each object on its own', async () => {
  const s = store();
  const before = await s.getState();
  const r = await s.set({
    create: { a: { roles: ['person'], name: 'Luis' }, b: { id: 'acme', name: 'repetido' }, c: { id: 'bea', name: 'Bea' } },
    update: {
      ana: { familyName: null, 'email/0/value': 'ana@yard.example', 'address': { addressLocality: 'Hilltown' } },
      depot: { 'address/postalCode': '08202', 'address/streetAddress': 'Camí 1' },
      nadie: { name: 'x' },
      acme: { 'telephone/3/value': '1' },
      accounts: { id: 'otro' }   // it is also destroyed: willDestroy, not the patch's own error
    },
    destroy: ['accounts', 'fantasma']
  });

  assert.equal(r.oldState, before);
  assert.match(r.created.a.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(r.created.c, { id: 'bea' });
  assert.deepEqual(r.notCreated, { b: { type: 'invalidProperties', properties: ['id'] } });
  assert.deepEqual(r.updated, { ana: null, depot: null });
  assert.deepEqual(Object.fromEntries(Object.entries(r.notUpdated).map(([id, e]) => [id, e.type])), { nadie: 'notFound', acme: 'invalidPatch', accounts: 'willDestroy' });
  assert.deepEqual(r.destroyed, ['accounts']);
  assert.deepEqual(r.notDestroyed, { fantasma: { type: 'notFound' } });
  assert.equal(r.newState, await s.getState());
  assert.notEqual(r.newState, before);

  const { list } = await s.get({ ids: ['ana', 'depot', 'acme', r.created.a.id] });
  const { familyName, ...ana } = ENTRIES[3];
  assert.deepEqual(list[0], { ...ana, email: [{ value: 'ana@yard.example', type: 'work' }], address: { addressLocality: 'Hilltown' } });
  assert.deepEqual(list[1].address, { addressLocality: 'Riverton', postalCode: '08202', streetAddress: 'Camí 1' });
  assert.deepEqual(list[2], ENTRIES[0], 'the one whose patch was wrong is as it was');
  assert.deepEqual(list[3], { id: r.created.a.id, roles: ['person'], name: 'Luis' });
  assert.deepEqual((await s.query()).ids, ['acme', 'depot', 'ana', r.created.a.id, 'bea']);
});

test('set: only if the list is still in that state; and a check says which properties are wrong', async () => {
  const s = store(ENTRIES, { check: object => (object.name ? [] : ['name']) });
  const { state } = await s.get({ ids: [] });
  await s.set({ update: { acme: { name: 'Cabin Ltd 2' } } });
  await assert.rejects(s.set({ ifInState: state, update: { acme: { name: 'tarde' } } }), fails('stateMismatch'));
  assert.equal((await s.get({ ids: ['acme'] })).list[0].name, 'Cabin Ltd 2');

  const r = await s.set({ ifInState: await s.getState(), create: { x: { roles: ['site'] } }, update: { ana: { name: null } } });
  assert.deepEqual(r.notCreated.x, { type: 'invalidProperties', properties: ['name'] });
  assert.deepEqual(r.notUpdated.ana, { type: 'invalidProperties', properties: ['name'] });
  assert.equal(r.newState, r.oldState, 'nothing changed, so the state is the same');
});

test('set: check also gets the object as it was, and prepare gives the one that is kept, only for what passed the check', async () => {
  const calls = [];
  const s = store(ENTRIES, {
    check: (object, before) => { calls.push([object.name, before?.name]); return object.name === 'bad' || object.stamp !== before?.stamp ? ['name'] : []; },
    prepare: (object, before) => ({ ...object, stamp: (before?.stamp ?? 0) + 1 })
  });
  const r = await s.set({ create: { ok: { name: 'Good' }, no: { name: 'bad' } }, update: { acme: { name: 'Cabin 2' }, accounts: { name: 'bad' } } });
  assert.deepEqual(r.notCreated, { no: { type: 'invalidProperties', properties: ['name'] } });
  assert.deepEqual(r.notUpdated, { accounts: { type: 'invalidProperties', properties: ['name'] } });
  assert.deepEqual(calls.map(([, before]) => before), [undefined, undefined, 'Cabin Ltd', 'Accounts']);
  const [kept, untouched] = (await s.get({ ids: [r.created.ok.id, 'accounts'] })).list;
  assert.equal(kept.stamp, 1);
  assert.equal(untouched.stamp, undefined);

  // a check that sees a change to what only the store sets refuses it
  const again = await s.set({ update: { acme: { stamp: 7 } } });
  assert.deepEqual(again.notUpdated.acme, { type: 'invalidProperties', properties: ['name'] });
  assert.equal((await s.get({ ids: ['acme'] })).list[0].stamp, 1);
});

test('changes: each id once, by how it was and how it is; in pieces with maxChanges; and a state that was never seen cannot be told', async () => {
  const s = store();
  const start = await s.getState();
  const { created } = await s.set({ create: { a: { name: 'Uno' }, b: { name: 'Dos' } }, update: { acme: { name: 'X' } } });
  await s.set({ update: { acme: { name: 'Y' }, [created.a.id]: { name: 'Uno bis' } }, destroy: [created.b.id, 'depot'] });
  const now = await s.getState();
  assert.notEqual(now, start);

  const all = await s.changes({ sinceState: start });
  assert.deepEqual(all, { oldState: start, newState: now, hasMoreChanges: false, created: [created.a.id], updated: ['acme'], destroyed: ['depot'] },
    'what was created and removed in between is not there');
  assert.deepEqual(await s.changes({ sinceState: now }), { oldState: now, newState: now, hasMoreChanges: false, created: [], updated: [], destroyed: [] });

  const first = await s.changes({ sinceState: start, maxChanges: 2 });
  assert.equal(first.hasMoreChanges, true);
  assert.match(first.newState, /^@t:\d+$/);
  const rest = await s.changes({ sinceState: first.newState });
  assert.equal(rest.hasMoreChanges, false);
  assert.equal(rest.newState, now);

  await assert.rejects(s.changes({ sinceState: 'otro:0' }), fails('cannotCalculateChanges'));
  await assert.rejects(s.changes({ sinceState: '@otro:0' }), fails('cannotCalculateChanges'));
  await assert.rejects(s.changes({ sinceState: '@t:99' }), fails('cannotCalculateChanges'));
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

  const start = await s.getState();
  await s.set({ update: { acme: { name: 'X' } } });
  const afterFirst = await s.getState();
  await telling.update(items => items.filter(i => i.id !== 'depot'));
  feed.dispatchEvent(new CustomEvent('change', { detail: { collection: 'memberships', added: ['m1'], changed: [], removed: [] } }));
  assert.deepEqual(await s.changes({ sinceState: start }), { oldState: start, newState: await s.getState(), hasMoreChanges: false, created: [], updated: ['acme'], destroyed: ['depot'] });
  // another store over the same list is in the same state
  assert.equal(await other.getState(), await s.getState());
  await assert.rejects(other.set({ ifInState: afterFirst, destroy: ['ana'] }), fails('stateMismatch'));
});

test('state: it comes from what is stored, so another instance over the same list sees the same one, and ifInState is checked against the list that is there', async () => {
  const list = ListStore.memory(ENTRIES);
  const [a, b] = [new ListStore({ list }), new ListStore({ list })];
  const start = await a.getState();
  assert.equal(await b.getState(), start);
  assert.equal((await a.get()).state, start);
  assert.equal((await a.query()).queryState, start);

  // b writes, and a, which knew nothing, finds it at once: in its state and in a write that expected the old one
  const { newState } = await b.set({ update: { acme: { name: 'Otro' } } });
  assert.notEqual(newState, start);
  assert.equal(await a.getState(), newState);
  await assert.rejects(a.set({ ifInState: start, destroy: ['ana'] }), fails('stateMismatch'));
  // and from a state it never saw it cannot tell what changed
  await assert.rejects(a.changes({ sinceState: start }), fails('cannotCalculateChanges'));
  assert.deepEqual(await a.changes({ sinceState: newState }), { oldState: newState, newState, hasMoreChanges: false, created: [], updated: [], destroyed: [] });
});

test('stamp: while the cheap stamp of the list is the same the list is not read again, and when it changes (or a write goes through here) it is', async () => {
  const memory = ListStore.memory(ENTRIES);
  let reads = 0;
  let stamp = 1;
  const list = { read: () => { reads++; return memory.read(); }, update: memory.update, stamp: () => String(stamp) };
  const s = new ListStore({ list, conditions: CONDITIONS });
  const first = await s.getState();
  await s.query({ filter: { role: 'site' } });
  await s.get({ ids: ['ana'] });
  assert.equal(reads, 1);
  assert.equal(await s.getState(), first);

  stamp = 2;
  await s.query();
  assert.equal(reads, 2);
  await s.set({ update: { acme: { name: 'Z' } } });
  stamp = 3;
  assert.equal((await s.get({ ids: ['acme'] })).list[0].name, 'Z');
  assert.equal(reads, 3);
  assert.notEqual(await s.getState(), first);

  // what a caller does with an answer does not reach the list that is kept
  (await s.get({ ids: ['acme'] })).list[0].name = 'cambiado';
  assert.equal((await s.get({ ids: ['acme'] })).list[0].name, 'Z');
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
  assert.equal(Filter.hasText(['Cabin Peña', undefined, 7, { x: 'no' }], 'pena 7'), true);
  assert.equal(Filter.hasText(['Cabin Peña'], 'peña acme'), false);
  assert.equal(Filter.hasText(['algo'], ''), true);
});

test('ViewStore.get: it reads once, so another write in between cannot give the state of a list that the answer does not have', async () => {
  const memory = ListStore.memory(ENTRIES);
  let armed = false;
  let reads = 0;
  // someone else writes at the start of the second read of the list, as another tab would
  const list = { read: async () => {
    if (armed && ++reads === 2) await all.set({ create: { x: { id: 'late', roles: ['site'], name: 'Late' } } });
    return memory.read();
  }, update: memory.update };
  const all = new ListStore({ list, conditions: CONDITIONS, sorts: SORTS });
  const sites = new ViewStore({ store: all, filter: { role: 'site' }, conditions: CONDITIONS });
  const before = (await all.get()).state;

  armed = true;
  const { state, list: found } = await sites.get();
  assert.equal(reads, 1, 'one read');
  // if the answer does not have the new site, its state is the one before it
  assert.ok(found.some(item => item.id === 'late') || state === before);
});
