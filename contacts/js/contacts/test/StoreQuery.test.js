import test from 'node:test';
import assert from 'node:assert/strict';
import { ListStore } from '../ListStore.js';
import { MasterStore } from '../MasterStore.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';

const store = () => new ListStore({ list: ListStore.memory([{ id: 'a', roles: ['site'], name: 'A' }, { id: 'b', roles: ['team'], name: 'B' }, { id: 'c', roles: ['site'], name: 'C' }]), conditions: MasterStore.conditionsOf('entries') });

test('StoreQuery.all: everything the store has, in its order', async () => {
  assert.deepEqual((await StoreQuery.all(store())).map(e => e.id), ['a', 'b', 'c']);
});

test('StoreQuery.ids: the ids of what meets the filter, or of everything without one', async () => {
  assert.deepEqual([...await StoreQuery.ids(store())], ['a', 'b', 'c']);
  assert.deepEqual([...await StoreQuery.ids(store(), { filter: { role: 'site' } })], ['a', 'c']);
});

test('StoreQuery.list and one: what meets the filter, whole or only those fields; one by id, and only if it also meets the filter', async () => {
  assert.deepEqual(await StoreQuery.list(store(), { filter: { role: 'team' } }, ['name']), [{ id: 'b', name: 'B' }]);
  assert.equal((await StoreQuery.one(store(), 'a'))?.name, 'A');
  assert.equal(await StoreQuery.one(store(), 'a', { role: 'team' }), undefined);
});
