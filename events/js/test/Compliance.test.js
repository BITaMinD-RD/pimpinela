import test from 'node:test';
import { readFileSync } from 'node:fs';
import { ListStore } from 'pimpinela-core/ListStore.js';
import { Wire } from 'pimpinela-core/Wire.js';
import { WireStore } from 'pimpinela-core/WireStore.js';
import { Compliance } from 'pimpinela-core/compliance/Compliance.js';
import { EventStore } from '../EventStore.js';
import { CalendarStore } from '../CalendarStore.js';

/** Where the compliance cases are: those of the contract, in `spec/` of this package, or the file named by the variable `EVENTS_CASES` */
const CASES_PATH = process.env.EVENTS_CASES || new URL('../../spec/compliance/cases.json', import.meta.url);

/** @type {Compliance.Cases} */
const DATA = JSON.parse(readFileSync(CASES_PATH, 'utf8'));

// The cases load their items as they are, one collection each, so the store of events has no calendars to look at
const CAPABILITY = 'urn:pimpinela:events';
const KINDS = { events: 'CalendarEvent', calendars: 'Calendar' };
const local = ({ items, conditions }) => {
  const list = ListStore.memory(items);
  return conditions === 'events' ? new EventStore({ list }) : new CalendarStore({ list });
};

/** @type {Record<string, Compliance.MakeStore>} The stores that have to meet the same cases */
const STORES = {
  EventStore: local,
  // the same, asked through the wire of core: the request and the response go through json, and an error comes back as a StoreError of its type
  WireStore: ({ items, conditions }) => {
    const send = Wire.local({ [KINDS[conditions]]: local({ items, conditions }) }, [CAPABILITY]);
    return new WireStore({ send, kind: KINDS[conditions], capability: CAPABILITY });
  }
};

for (const [storeName, makeStore] of Object.entries(STORES)) {
  for (const testCase of DATA.cases) {
    test(`${storeName}: ${testCase.name}`, () => Compliance.runCase(testCase, makeStore, DATA.datasets));
  }
}

// a store whose ids are set by its engine: it ignores the one the object brings; none of these cases is about clientId
test('a store that ignores the ids of create passes every case', async () => {
  const engine = setup => {
    const store = local(setup);
    return { get: a => store.get(a), query: a => store.query(a), changes: a => store.changes(a), getState: () => store.getState(),
      set: ({ create, ...rest } = {}) => store.set({ ...rest, create: create && Object.fromEntries(Object.entries(create).map(([name, { id, ...object }]) => [name, object])) }) };
  };
  const failed = (await Compliance.run(DATA, engine, ['recurrence'])).filter(result => result.error);
  if (failed.length) throw new Error(failed.map(result => `${result.name}: ${result.error?.message}`).join('\n'));
});
