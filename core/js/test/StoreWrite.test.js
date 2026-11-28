import test from 'node:test';
import assert from 'node:assert/strict';
import { ListStore } from '../ListStore.js';
import { StoreWrite } from '../StoreWrite.js';
import { StoreError } from '../StoreError.js';

test('StoreWrite.diff: what is new, the fields that change (null the ones removed) and what is gone, by id', () => {
  const before = [{ id: 'a', name: 'A', notes: 'n' }, { id: 'b', name: 'B' }, { id: 'c', tags: [1] }];
  const after = [{ id: 'c', tags: [1, 2] }, { id: 'a', name: 'A' }, { id: 'd', name: 'D' }];
  assert.deepEqual(StoreWrite.diff(before, after), {
    create: { d: { id: 'd', name: 'D' } },
    update: { a: { notes: null }, c: { tags: [1, 2] } },
    destroy: ['b']
  });
  assert.deepEqual(StoreWrite.diff(before, structuredClone(before)), { create: {}, update: {}, destroy: [] });
});

test('StoreWrite.change: writes only the difference, and not at all if there is none', async () => {
  const store = new ListStore({ list: ListStore.memory([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]) });
  const state = await store.getState();
  await StoreWrite.change(store, list => list);
  await StoreWrite.change(store, () => undefined);
  assert.equal(await store.getState(), state);

  await StoreWrite.change(store, list => [{ ...list[0], name: 'AA' }, { id: 'c' }]);
  assert.deepEqual((await store.get()).list, [{ id: 'a', name: 'AA' }, { id: 'c' }]);
});

test('StoreWrite.change: if the list changes in between (stateMismatch) it reads again; if it never stops, it fails', async () => {
  const store = new ListStore({ list: ListStore.memory([{ id: 'a', n: 1 }]) });
  let rival = 1;
  const seen = [];
  await StoreWrite.change(store, async list => {
    seen.push(list[0].n);
    if (rival-- > 0) await store.set({ update: { a: { n: 10 } } });   // someone else writes after reading
    return [{ id: 'a', n: list[0].n + 1 }];
  });
  assert.deepEqual(seen, [1, 10]);
  assert.equal((await store.get()).list[0].n, 11);

  await assert.rejects(StoreWrite.change(store, async list => {
    await store.set({ update: { a: { n: Math.random() } } });
    return [{ id: 'a', n: 0 }];
  }), /no deja de cambiar/);
});

test('StoreWrite.check: what does not get in becomes an error that says which and why', () => {
  StoreWrite.check({ notCreated: {}, notUpdated: {} });
  assert.throws(() => StoreWrite.check({ notUpdated: { a: StoreError.setError('notFound') } }), /a \(notFound\)/);
  assert.throws(() => StoreWrite.check({ notDestroyed: { b: StoreError.setError('forbidden', 'no') } }), /b \(forbidden: no\)/);
});
