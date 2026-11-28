// @ts-check
import test from 'node:test';
import { loadCases } from './cases.js';
import { ListStore } from 'pimpinela-core/ListStore.js';
import { MasterStore } from '../MasterStore.js';
import { ViewStore } from 'pimpinela-core/ViewStore.js';
import { ENTRY_CONDITIONS, MEMBERSHIP_CONDITIONS, ENTRY_SORTS, MEMBERSHIP_SORTS } from '../Conditions.js';
import { Membership } from '../Membership.js';
import { Compliance } from 'pimpinela-core/compliance/Compliance.js';

/** @type {Compliance.Cases} */
const DATA = loadCases();
// The roles that only say what something takes part in, and that the store does not follow going up or down (`looseRoles` of `cases.json`)
for (const role of DATA.looseRoles) Membership.addLooseRole(role);
const CONDITIONS = { entries: ENTRY_CONDITIONS, memberships: MEMBERSHIP_CONDITIONS };
const SORTS = { entries: ENTRY_SORTS, memberships: MEMBERSHIP_SORTS };

/** @type {Record<string, Compliance.MakeStore>} The stores that have to meet the same cases */
const STORES = {
  ListStore: ({ items, conditions }) => new ListStore({ list: ListStore.memory(items), conditions: CONDITIONS[/** @type {'entries'} */ (conditions)], sorts: SORTS[/** @type {'entries'} */ (conditions)] }),
  // a fake repository that reads and writes the whole master
  MasterStore: ({ items, conditions }) => {
    let master = items;
    const repo = { getMaster: async () => structuredClone(master), updateMaster: async (/** @type {string} */ _kind, /** @type {any} */ change) => { master = (await change(structuredClone(master))) ?? master; } };
    return MasterStore.of(repo, conditions, { conditions: CONDITIONS[/** @type {'entries'} */ (conditions)] });
  },
  // a part that lets everything through
  ViewStore: ({ items, conditions }) => {
    const conds = CONDITIONS[/** @type {'entries'} */ (conditions)];
    return new ViewStore({ store: new ListStore({ list: ListStore.memory(items), conditions: conds, sorts: SORTS[/** @type {'entries'} */ (conditions)] }), filter: {}, conditions: conds });
  }
};

for (const [storeName, makeStore] of Object.entries(STORES)) {
  for (const testCase of DATA.cases) {
    test(`${storeName}: ${testCase.name}`, () => Compliance.runCase(testCase, makeStore, DATA.datasets));
  }
}

// a store whose ids are set by its engine: it ignores the one the object brings; everything that is not `clientId`'s passes
test('a store that ignores the ids of create passes every case that is not clientId', async () => {
  const engine = ({ items, conditions }) => {
    const store = new ListStore({ list: ListStore.memory(items), conditions: CONDITIONS[/** @type {'entries'} */ (conditions)], sorts: SORTS[/** @type {'entries'} */ (conditions)] });
    return { get: a => store.get(a), query: a => store.query(a), changes: a => store.changes(a), getState: () => store.getState(),
      set: ({ create, ...rest } = {}) => store.set({ ...rest, create: create && Object.fromEntries(Object.entries(create).map(([name, { id, ...object }]) => [name, object])) }) };
  };
  const failed = (await Compliance.run(DATA, engine, [])).filter(result => result.error);
  if (failed.length) throw new Error(failed.map(result => `${result.name}: ${result.error?.message}`).join('\n'));
});
