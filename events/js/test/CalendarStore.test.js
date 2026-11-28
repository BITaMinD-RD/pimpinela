import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ListStore } from 'pimpinela-core/ListStore.js';
import { StoreError } from 'pimpinela-core/StoreError.js';
import { CalendarStore } from '../CalendarStore.js';

const { datasets } = JSON.parse(readFileSync(process.env.EVENTS_CASES || new URL('../../spec/compliance/cases.json', import.meta.url), 'utf8'));
const fails = type => error => error instanceof StoreError && error.type === type;
const ids = async (store, args) => (await store.query(args)).ids;

test('Calendar: a name is needed, defaults are set, and sharing is not in this draft', async () => {
  const calendars = new CalendarStore({ list: ListStore.memory(datasets.calendars) });
  const r = await calendars.set({ create: {
    a: { name: 'Work' }, b: { color: 'red' }, c: { name: 'X', timeZone: 'Mars/Olympus' }, d: { name: 'X', shareWith: {} }, e: { name: 'Y', 'calendar.role': 'league', sortOrder: 5, isVisible: false }, f: { name: 'Z', sources: [{ provider: 'ics', ref: 'a' }] }
  } });
  assert.deepEqual(r.notCreated, { b: { type: 'invalidProperties', properties: ['name'] }, c: { type: 'invalidProperties', properties: ['timeZone'] }, d: { type: 'invalidProperties', properties: ['shareWith'] } });
  const [a, e] = (await calendars.get({ ids: [r.created.a.id, r.created.e.id] })).list;
  assert.deepEqual(a, { id: r.created.a.id, name: 'Work', sortOrder: 0, isVisible: true });
  assert.equal(e['calendar.role'], 'league');
  assert.deepEqual(await ids(calendars, { sort: [{ property: 'sortOrder', isAscending: false }], limit: 1 }), [r.created.e.id]);
  assert.deepEqual(await ids(calendars, { filter: { isVisible: false } }), [r.created.e.id]);
  assert.deepEqual(await ids(calendars, { filter: { name: 'sport' } }), ['cal-sport']);
  assert.deepEqual(await ids(calendars, { filter: { source: { provider: 'ics', ref: 'a' } } }), [r.created.f.id]);
  await assert.rejects(calendars.query({ sort: [{ property: 'color' }] }), fails('unsupportedSort'));
});
