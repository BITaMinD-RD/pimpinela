import test from 'node:test';
import assert from 'node:assert/strict';
import { MasterStore } from '../MasterStore.js';
import { MasterEditor } from '../MasterEditor.js';
import { MembershipEditor } from '../MembershipEditor.js';
import { StoreError } from 'pimpinela-core/StoreError.js';

/** A repository whose masters are plain lists, with the calls the editors need */
const repo = lists => {
  const data = structuredClone(lists);
  const self = {
    data,
    storeOf: kind => MasterStore.of(self, kind),
    getMaster: async kind => structuredClone(data[kind] ?? []),
    saveMaster: async (kind, list) => { data[kind] = structuredClone(list); },
    updateMaster: async (kind, change) => {
      const list = await change(structuredClone(data[kind] ?? []));
      if (list) data[kind] = structuredClone(list);
    },
    updateFile: async () => {},
    read: async () => null,
    names: async () => []
  };
  return self;
};

test('MasterEditor writes through the store: save sends only the changed fields, and retries if the list changed under it', async () => {
  const r = repo({ things: [{ id: 'a', name: 'A', notes: 'n' }, { id: 'b', name: 'B' }] });
  const real = r.storeOf.bind(r);
  const sets = [];
  let rival = 1;
  r.storeOf = kind => {
    const store = real(kind);
    return {
      get: args => store.get(args),
      query: args => store.query(args),
      set: async args => {
        sets.push(args);
        if (rival-- > 0) await store.set({ update: { b: { name: 'BB' } } });   // someone else writes first: stateMismatch
        return store.set(args);
      }
    };
  };
  const editor = new MasterEditor(r, 'things');

  const saved = await editor.save('a', { name: ' AA ', notes: '' });
  assert.deepEqual(saved, { id: 'a', name: 'AA' });
  assert.equal(sets.length, 2);
  assert.deepEqual(sets[1].update, { a: { name: 'AA', notes: null } });
  assert.deepEqual(r.data.things, [{ id: 'a', name: 'AA' }, { id: 'b', name: 'BB' }]);
  await assert.rejects(editor.save('zz', { name: 'x' }), /No hay ninguna entrada zz/);
});

test('MasterEditor.create: through set, and an id that is taken is replaced by another', async () => {
  const r = repo({ things: [{ id: 'x1', name: 'Old' }] });
  const ids = ['x1', 'x1', 'x2'];
  const editor = new MasterEditor(r, 'things', { newId: () => ids.shift(), sources: false });
  const made = await editor.create({ name: 'New' });
  assert.deepEqual(made, { id: 'x2', name: 'New' });
  assert.deepEqual(r.data.things.map(t => t.id), ['x1', 'x2']);
});

test('MasterEditor.create: a failure of the store that is not a taken id is an error', async () => {
  const r = repo({ things: [] });
  r.storeOf = () => ({ set: async () => ({ notCreated: { new: StoreError.setError('forbidden') } }) });
  await assert.rejects(new MasterEditor(r, 'things', { sources: false }).create({ name: 'N' }), /forbidden/);
});

test('MasterEditor.merge: the one that stays gets what it lacked, the other is destroyed', async () => {
  const r = repo({ things: [{ id: 'k', name: 'K' }, { id: 'd', name: 'D', color: 'red', sources: [{ provider: 'p', ref: '1' }] }] });
  const editor = new MasterEditor(r, 'things');
  editor.links = { rename: async () => {} };
  const summary = await editor.merge('k', 'd');
  assert.deepEqual(r.data.things, [{ id: 'k', name: 'K', color: 'red', sources: [{ provider: 'p', ref: '1' }] }]);
  assert.deepEqual(summary.files, ['things']);
});

test('MembershipEditor: one that is alone in its place removes the others of the member through destroy, and reordering a group renumbers by update', async () => {
  const r = repo({
    persons: [{ id: 'p' }], teams: [{ id: 't1' }, { id: 't2' }], organizations: [],
    memberships: [{ id: 'm1', member: 'p', memberOf: 't1', position: 1 }, { id: 'm2', member: 'q', memberOf: 't1', position: 2 }]
  });
  let n = 0;
  const editor = new MembershipEditor(r, () => `n${++n}`, { single: ['persons'] });
  const made = await editor.create({ member: 'p', memberOf: 't2' });
  assert.deepEqual(r.data.memberships.map(m => m.id), ['m2', made.id]);

  await editor.reorder(['m2', 'm1'], 'memberOf');
  assert.deepEqual(r.data.memberships.find(m => m.id === 'm2').position, 1);
});
