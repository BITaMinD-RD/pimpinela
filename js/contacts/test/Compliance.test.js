// @ts-check
import test from 'node:test';
import { loadCases } from './cases.js';
import { ListStore } from '../ListStore.js';
import { MasterStore } from '../MasterStore.js';
import { ViewStore } from '../ViewStore.js';
import { ENTRY_CONDITIONS, MEMBERSHIP_CONDITIONS, ENTRY_SORTS, MEMBERSHIP_SORTS } from '../Conditions.js';
import { Membership } from '../Membership.js';
import { Compliance } from '../compliance/Compliance.js';

/** @type {Compliance.Cases} */
const DATA = loadCases();
// Los roles que solo dicen en que participa algo, y que el almacen no sigue al subir ni al bajar (`looseRoles` de `cases.json`)
for (const role of DATA.looseRoles) Membership.addLooseRole(role);
const CONDITIONS = { entries: ENTRY_CONDITIONS, memberships: MEMBERSHIP_CONDITIONS };
const SORTS = { entries: ENTRY_SORTS, memberships: MEMBERSHIP_SORTS };

/** @type {Record<string, Compliance.MakeStore>} Los almacenes que tienen que cumplir los mismos casos */
const STORES = {
  ListStore: ({ items, conditions }) => new ListStore({ list: ListStore.memory(items), conditions: CONDITIONS[/** @type {'entries'} */ (conditions)], sorts: SORTS[/** @type {'entries'} */ (conditions)] }),
  // un repositorio de mentira que lee y escribe el maestro entero
  MasterStore: ({ items, conditions }) => {
    let master = items;
    const repo = { getMaster: async () => structuredClone(master), updateMaster: async (/** @type {string} */ _kind, /** @type {any} */ change) => { master = (await change(structuredClone(master))) ?? master; } };
    return MasterStore.of(repo, conditions, { conditions: CONDITIONS[/** @type {'entries'} */ (conditions)] });
  },
  // una parte que lo deja pasar todo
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

// un almacen cuyos ids pone su motor: ignora el que trae el objeto; pasa todo lo que no es de `clientId`
test('a store that ignores the ids of create passes every case that is not clientId', async () => {
  const engine = ({ items, conditions }) => {
    const store = new ListStore({ list: ListStore.memory(items), conditions: CONDITIONS[/** @type {'entries'} */ (conditions)], sorts: SORTS[/** @type {'entries'} */ (conditions)] });
    return { get: a => store.get(a), query: a => store.query(a), changes: a => store.changes(a), get state() { return store.state; },
      set: ({ create, ...rest } = {}) => store.set({ ...rest, create: create && Object.fromEntries(Object.entries(create).map(([name, { id, ...object }]) => [name, object])) }) };
  };
  const failed = (await Compliance.run(DATA, engine, [])).filter(result => result.error);
  if (failed.length) throw new Error(failed.map(result => `${result.name}: ${result.error?.message}`).join('\n'));
});
