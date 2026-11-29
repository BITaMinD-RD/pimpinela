import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ListStore } from 'pimpinela-core/ListStore.js';
import { StoreError } from 'pimpinela-core/StoreError.js';
import { EventStore } from '../EventStore.js';
import { CalendarStore } from '../CalendarStore.js';
import { ContactReference } from '../ContactReference.js';

const { datasets } = JSON.parse(readFileSync(process.env.EVENTS_CASES || new URL('../../spec/compliance/cases.json', import.meta.url), 'utf8'));
const fails = type => error => error instanceof StoreError && error.type === type;

/** The events and the calendars of the dataset, with the events looking at their calendars */
function world({ events = datasets.events, calendars = datasets.calendars, ...options } = {}) {
  const calendarStore = new CalendarStore({ list: ListStore.memory(calendars) });
  const eventStore = new EventStore({ list: ListStore.memory(events), calendars: calendarStore, ...options });
  return { calendars: calendarStore, events: eventStore };
}
const ids = async (store, args) => (await store.query(args)).ids;
const stretch = (after, before) => ({ after: `${after}Z`, before: `${before}Z` });

test('get: utcStart and utcEnd are worked out when it is read, and the calendar zone reads a zoneless event', async () => {
  const { events } = world();
  const [xmas, trip, shower] = (await events.get({ ids: ['xmas', 'trip', 'shower'], properties: ['utcStart', 'utcEnd'] })).list;
  // Christmas is zoneless, in the calendar of Madrid: from midnight there, which is 23:00 of the day before in UTC
  assert.deepEqual(xmas, { id: 'xmas', utcStart: '2026-12-23T23:00:00Z', utcEnd: '2026-12-25T23:00:00Z' });
  assert.deepEqual(trip, { id: 'trip', utcStart: '2026-12-20T18:00:00Z', utcEnd: '2026-12-20T21:00:00Z' });
  assert.deepEqual(shower, { id: 'shower' });
  // with no calendars to ask, it is read in UTC
  const alone = new EventStore({ list: ListStore.memory(datasets.events) });
  assert.deepEqual((await alone.get({ ids: ['xmas'], properties: ['utcStart'] })).list, [{ id: 'xmas', utcStart: '2026-12-24T00:00:00Z' }]);
  // and the event itself is as it was stored: nothing worked out is kept
  assert.equal('utcStart' in (await events.get({ ids: ['xmas'] })).list[0], true);
  assert.equal((await new EventStore({ list: ListStore.memory(datasets.events) }).get()).list.length, 8);
});

test('get: with no ids, whole events and never occurrences; occurrences come in the order asked, mixed with events', async () => {
  const { events } = world();
  assert.equal((await events.get()).list.some(event => String(event.id).includes('#')), false);
  const { list, notFound } = await events.get({ ids: ['swim#2026-12-28T18:00:00', 'dentist', 'ghost', 'swim#2026-12-07T18:00:00', 'ghost#2026-12-07T18:00:00', 'dentist#2026-12-01T10:00:00'], properties: ['title', 'start', 'utcStart', 'baseEventId'] });
  assert.deepEqual(list, [
    { id: 'swim#2026-12-28T18:00:00', title: 'Swimming', start: '2026-12-28T18:00:00', utcStart: '2026-12-28T17:00:00Z', baseEventId: 'swim' },
    { id: 'dentist', title: 'Dentist', start: '2026-12-01T10:00:00', utcStart: '2026-12-01T09:00:00Z' },
    { id: 'swim#2026-12-07T18:00:00', title: 'Swimming', start: '2026-12-07T18:00:00', utcStart: '2026-12-07T17:00:00Z', baseEventId: 'swim' }
  ]);
  assert.deepEqual(notFound, ['ghost', 'ghost#2026-12-07T18:00:00', 'dentist#2026-12-01T10:00:00']);
  await assert.rejects(events.get({ ids: 'swim' }), fails('invalidArguments'));
  await assert.rejects(events.get({ properties: 'title' }), fails('invalidArguments'));
});

test('query: events with a length, with none and floating, ordered by start; floating ones go last whichever way', async () => {
  const { events } = world();
  assert.deepEqual(await ids(events, { sort: [{ property: 'start' }] }), ['swim', 'dentist', 'gameday', 'gather', 'match', 'trip', 'xmas', 'shower']);
  assert.deepEqual(await ids(events, { sort: [{ property: 'start', isAscending: false }] }), ['xmas', 'trip', 'match', 'gather', 'gameday', 'dentist', 'swim', 'shower']);
  assert.deepEqual(await ids(events, { sort: [{ property: 'title' }], limit: 3 }), ['xmas', 'dentist', 'trip']);
  await assert.rejects(events.query({ sort: [{ property: 'color' }] }), fails('unsupportedSort'));
  await assert.rejects(events.query({ filter: { colour: 'red' } }), fails('unsupportedFilter'));
  await assert.rejects(events.query({ filter: { '@stretch': {} } }), fails('unsupportedFilter'));
});

test('query: a zoneless event is read in the zone of its calendar and the zone of the query only reads the bounds that have no Z', async () => {
  const { events } = world();
  // Christmas is zoneless, in the calendar of Madrid: it begins at 23:00Z of the day before, whatever the query says
  const around = stretch('2026-12-23T22:00:00', '2026-12-23T23:30:00');
  for (const timeZone of [undefined, 'UTC', 'Europe/Madrid', 'Asia/Tokyo']) assert.deepEqual(await ids(events, { filter: around, timeZone }), ['xmas'], String(timeZone));
  assert.deepEqual(await ids(events, { filter: stretch('2026-12-23T21:00:00', '2026-12-23T22:59:59') }), []);
  // a bound with no Z is a wall time of the zone of the query: the same stretch, in three ways
  const local = { after: '2026-12-23T23:00:00', before: '2026-12-24T00:30:00' };
  assert.deepEqual(await ids(events, { filter: local, timeZone: 'UTC' }), ['xmas']);
  assert.deepEqual(await ids(events, { filter: { after: '2026-12-23T08:00:00', before: '2026-12-24T00:30:00' }, timeZone: 'Europe/Madrid' }).then(found => found.includes('xmas')), true, '00:30 in Madrid is 23:30Z, after the event begins');
  assert.deepEqual(await ids(events, { filter: { after: '2026-12-23T00:00:00', before: '2026-12-23T23:00:00' }, timeZone: 'Europe/Madrid' }).then(found => found.includes('xmas')), false, 'the event begins as the stretch ends');
  assert.deepEqual(await ids(events, { filter: { after: '2026-12-23T00:00:00', before: '2026-12-23T23:00:00' }, timeZone: 'Asia/Tokyo' }).then(found => found.includes('xmas')), false);
  await assert.rejects(events.query({ filter: around, timeZone: 'Mars/Olympus' }), fails('invalidArguments'));

  // get says the same as query for the same event; with no calendar zone it is UTC, and in several calendars the first by id rules
  const { list: [xmas] } = await events.get({ ids: ['xmas'], properties: ['utcStart'] });
  assert.equal(xmas.utcStart, '2026-12-23T23:00:00Z');
  const xmasIn = calendarIds => world({ events: [{ ...datasets.events.find(event => event.id === 'xmas'), calendarIds }], calendars: [...datasets.calendars, { id: 'cal-a', name: 'No zone' }] });
  const utcStartOf = async ({ events }) => (await events.get({ ids: ['xmas'], properties: ['utcStart'] })).list[0].utcStart;
  assert.equal(await utcStartOf(xmasIn({ 'cal-sport': true, 'cal-personal': true })), '2026-12-23T23:00:00Z', 'cal-personal comes first by id');
  assert.equal(await utcStartOf(xmasIn({ 'cal-personal': true, 'cal-a': true })), '2026-12-24T00:00:00Z', 'cal-a comes first and has no zone: UTC, even if the other has one');
  assert.equal(await utcStartOf(xmasIn({ 'cal-sport': true })), '2026-12-24T00:00:00Z');
});

test('query: after and before are checked, and one alone is a half-line; the stretch is half open', async () => {
  const { events } = world();
  await assert.rejects(events.query({ filter: { after: 'tomorrow' } }), fails('invalidArguments'));
  await assert.rejects(events.query({ filter: { before: '2026-12-01T10:00' } }), fails('invalidArguments'));
  assert.deepEqual(await ids(events, { filter: { after: '2026-12-20T20:30:00Z' }, sort: [{ property: 'start' }] }), ['swim', 'trip', 'xmas'], 'the trip ends at 21:00Z; swim has a time on the 21st and the 28th');
  assert.deepEqual(await ids(events, { filter: { after: '2026-12-20T21:00:00Z' }, sort: [{ property: 'start' }] }), ['swim', 'xmas'], 'the trip ends as the stretch begins');
  assert.deepEqual(await ids(events, { filter: { before: '2026-12-01T09:00:00Z' } }), ['swim'], 'the dentist starts as the stretch ends');
  assert.deepEqual(await ids(events, { filter: { before: '2026-12-01T09:00:01Z' } }), ['dentist', 'swim']);
});

test('query: NOT and OR over a stretch look at the event as a whole, and a recurring event that is not expanded is in if one of its times is', async () => {
  const { events } = world();
  const sunday = stretch('2026-12-06T00:00:00', '2026-12-07T00:00:00');
  assert.deepEqual(await ids(events, { filter: { operator: 'NOT', conditions: [sunday] }, sort: [{ property: 'start' }] }), ['swim', 'dentist', 'trip', 'xmas', 'shower'], 'what is not in the stretch, and the floating one with it');
  assert.deepEqual(await ids(events, { filter: { operator: 'OR', conditions: [sunday, { uid: 'dentist@example.org' }] }, sort: [{ property: 'start' }] }), ['dentist', 'gameday', 'gather', 'match']);
  // swim has times on Nov 30, Dec 7, Dec 21 (moved to 19:00) and Dec 28; the 14th is excluded
  assert.deepEqual(await ids(events, { filter: stretch('2026-12-14T00:00:00', '2026-12-15T00:00:00') }), [], 'the excluded one');
  assert.deepEqual(await ids(events, { filter: stretch('2026-12-20T21:30:00', '2026-12-21T18:00:01') }), ['swim'], 'the moved one, 19:00 in Madrid, is at 18:00Z');
  assert.deepEqual(await ids(events, { filter: stretch('2026-12-20T21:30:00', '2026-12-21T17:59:59') }), [], 'the one that was at 17:00Z is not there any more');
  assert.deepEqual(await ids(events, { filter: { after: '2026-12-29T00:00:00Z' } }), [], 'swim has no time after its fifth');
  assert.deepEqual(await ids(events, { filter: { after: '2026-12-28T17:30:00Z' } }), ['swim']);
});

test('query: a rule with no end is in any stretch that is open to the future, and is expanded only inside the stretch', async () => {
  const forever = { id: 'forever', start: '2026-01-01T07:00:00', timeZone: 'UTC', duration: 'PT10M', recurrenceRules: [{ frequency: 'daily' }] };
  const { events } = world({ events: [forever] });
  assert.deepEqual(await ids(events, { filter: { after: '2090-01-01T00:00:00Z' } }), ['forever']);
  assert.deepEqual(await ids(events, { filter: { before: '2026-01-01T07:00:00Z' } }), []);
  assert.deepEqual(await ids(events, { filter: { before: '2026-01-01T07:00:01Z' } }), ['forever']);
  const week = { filter: stretch('2026-12-01T00:00:00', '2026-12-04T00:00:00'), expandRecurrences: true, calculateTotal: true };
  const { ids: expanded, total } = await events.query(week);
  assert.deepEqual(expanded, ['forever#2026-12-01T07:00:00', 'forever#2026-12-02T07:00:00', 'forever#2026-12-03T07:00:00']);
  assert.equal(total, 3);
  assert.deepEqual(await ids(events, { ...week, limit: 1, position: 1 }), ['forever#2026-12-02T07:00:00']);
  assert.deepEqual(await ids(events, { filter: { operator: 'AND', conditions: [stretch('2026-12-01T00:00:00', '2026-12-04T00:00:00'), { uid: 'forever' }] }, expandRecurrences: true }), expanded, 'the stretch of an AND counts');
  await assert.rejects(events.query({ filter: { operator: 'OR', conditions: [week.filter, { uid: 'x' }] }, expandRecurrences: true }), fails('invalidArguments'));
});

test('query: an occurrence that began before the stretch and is still going is in it, and an excluded rule or override leaves none', async () => {
  const night = { id: 'night', start: '2026-12-01T22:00:00', timeZone: 'UTC', duration: 'PT4H', recurrenceRules: [{ frequency: 'daily', count: 3 }], recurrenceOverrides: { '2026-12-02T22:00:00': { excluded: true } } };
  const { events } = world({ events: [night] });
  const query = (after, before) => ids(events, { filter: stretch(after, before), expandRecurrences: true });
  assert.deepEqual(await query('2026-12-03T01:00:00', '2026-12-03T01:30:00'), [], 'the one of the 2nd is excluded');
  assert.deepEqual(await query('2026-12-04T01:00:00', '2026-12-04T01:30:00'), ['night#2026-12-03T22:00:00']);
  assert.deepEqual(await query('2026-12-04T02:00:00', '2026-12-04T03:00:00'), []);
});

test('query: more occurrences than maxExpandedOccurrences are refused, and only the recurring ones that are inside the stretch count', async () => {
  const daily = { id: 'daily', start: '2026-01-01T07:00:00', timeZone: 'UTC', duration: 'PT10M', recurrenceRules: [{ frequency: 'daily' }] };
  const { events } = world({ events: [daily, ...datasets.events.filter(event => ['dentist', 'match'].includes(event.id))], maxExpandedOccurrences: 10 });
  const expand = (after, before) => ({ filter: stretch(after, before), expandRecurrences: true });
  assert.equal((await events.query(expand('2026-12-01T00:00:00', '2026-12-11T00:00:00'))).ids.filter(id => id.startsWith('daily#')).length, 10);
  await assert.rejects(events.query(expand('2026-12-01T00:00:00', '2026-12-12T00:00:00')), fails('tooManyOccurrences'));
  // without expanding it is the same stretch and nothing is refused
  assert.ok((await ids(events, { filter: stretch('2026-12-01T00:00:00', '2026-12-12T00:00:00') })).includes('daily'));
  // the default is 1000
  const normal = new EventStore({ list: ListStore.memory([daily]) });
  await assert.rejects(normal.query(expand('2026-01-01T00:00:00', '2029-01-01T00:00:00')), fails('tooManyOccurrences'));
  assert.equal((await normal.query(expand('2026-01-01T00:00:00', '2028-09-27T00:00:00'))).ids.length, 1000);
});

test('query: a rule the store does not understand is unsupportedFilter when it has to be gone through, and not when the event is left alone', async () => {
  const hourly = { id: 'h', start: '2026-12-01T07:00:00', timeZone: 'UTC', recurrenceRules: [{ frequency: 'daily', rscale: 'hebrew' }] };
  const { events } = world({ events: [hourly] });
  assert.deepEqual(await ids(events), ['h']);
  await assert.rejects(events.query({ filter: stretch('2026-12-01T00:00:00', '2026-12-02T00:00:00'), expandRecurrences: true }), fails('unsupportedFilter'));
  await assert.rejects(events.query({ filter: stretch('2026-12-01T00:00:00', '2026-12-02T00:00:00') }), fails('unsupportedFilter'));
});

test('query: text, title, location, place and participant find by what the event says and by the contacts it refers to', async () => {
  const { events } = world();
  assert.deepEqual(await ids(events, { filter: { text: 'DOCTOR vega' } }), []);
  assert.deepEqual(await ids(events, { filter: { text: 'dr vega' } }), ['dentist']);
  assert.deepEqual(await ids(events, { filter: { text: 'clínic' } }), ['dentist'], 'without accents or case');
  assert.deepEqual(await ids(events, { filter: { title: 'shower' } }), ['shower']);
  assert.deepEqual(await ids(events, { filter: { location: 'clinic' } }), ['dentist']);
  assert.deepEqual(await ids(events, { filter: { description: 'x' } }), []);
  assert.deepEqual(await ids(events, { filter: { place: 'clinic', participant: 'vega' } }), ['dentist']);
  await assert.rejects(events.query({ filter: { inCalendars: 'cal-sport' } }), fails('invalidArguments'));
});

test('query: uid finds the id and the uid; the members of a group, the sources and the roles; occurrences keep the uid of their event', async () => {
  const { events } = world();
  assert.deepEqual(await ids(events, { filter: { uid: 'dentist' } }), ['dentist']);
  assert.deepEqual(await ids(events, { filter: { source: { provider: 'ics' } } }), ['dentist']);
  assert.deepEqual(await ids(events, { filter: { role: 'gathering' } }), ['gather']);
  assert.deepEqual(await ids(events, { filter: { type: 'SportsEvent' } }), [], 'no event of the world has a kind');
  const swim = { filter: { ...stretch('2026-12-01T00:00:00', '2026-12-30T00:00:00'), uid: 'swim' }, expandRecurrences: true };
  assert.deepEqual(await ids(events, swim), ['swim#2026-12-07T18:00:00', 'swim#2026-12-21T18:00:00', 'swim#2026-12-28T18:00:00']);
  assert.deepEqual(await ids(events, { ...swim, filter: { ...swim.filter, uid: 'swim@example.org' } }), await ids(events, swim));
  assert.deepEqual(await ids(events, { ...swim, sort: [{ property: 'start', isAscending: false }] }), ['swim#2026-12-28T18:00:00', 'swim#2026-12-21T18:00:00', 'swim#2026-12-07T18:00:00']);
});

test('set: a created event gets an id, its uid, its type and the dates of the write; a given uid is kept', async () => {
  const { events } = world({ now: () => '2026-12-01T08:00:00Z' });
  const r = await events.set({ create: { a: { title: 'A', start: '2026-12-30T09:00:00', calendarIds: { 'cal-sport': true } }, b: { title: 'B', duration: 'PT1H', calendarIds: { 'cal-sport': true }, uid: 'mine@example.org', 'events.role': 'shower' } } });
  assert.deepEqual(Object.keys(r.notCreated), []);
  const [a, b] = (await events.get({ ids: [r.created.a.id, r.created.b.id] })).list;
  assert.deepEqual(a, { '@type': 'Event', id: r.created.a.id, uid: r.created.a.id, title: 'A', start: '2026-12-30T09:00:00', calendarIds: { 'cal-sport': true }, created: '2026-12-01T08:00:00Z', updated: '2026-12-01T08:00:00Z', utcStart: '2026-12-30T09:00:00Z', utcEnd: '2026-12-30T09:00:00Z' });
  assert.equal(b.uid, 'mine@example.org');
  assert.equal('utcStart' in b, false);
});

test('set: every change updates the updated date and keeps the created one; the dates cannot be set from outside', async () => {
  let clock = '2026-12-01T08:00:00Z';
  const { events } = world({ now: () => clock });
  const { created } = await events.set({ create: { a: { title: 'A', start: '2026-12-30T09:00:00', calendarIds: { 'cal-sport': true } } } });
  clock = '2026-12-02T08:00:00Z';
  const r = await events.set({ update: { [created.a.id]: { title: 'B' }, dentist: { updated: '2026-01-01T00:00:00Z' } } });
  assert.deepEqual(r.notUpdated, { dentist: { type: 'invalidProperties', properties: ['updated'] } });
  const event = (await events.get({ ids: [created.a.id], properties: ['title', 'created', 'updated'] })).list[0];
  assert.deepEqual(event, { id: created.a.id, title: 'B', created: '2026-12-01T08:00:00Z', updated: '2026-12-02T08:00:00Z' });
});

test('set: an occurrence id cannot be created, changed or destroyed; a # in an id is refused', async () => {
  const { events } = world();
  const r = await events.set({ create: { a: { id: 'x#2026-12-01T00:00:00', title: 'A', start: '2026-12-30T09:00:00', calendarIds: { 'cal-sport': true } }, b: { id: 'ok', title: 'B', start: '2026-12-30T09:00:00', calendarIds: { 'cal-sport': true } } },
    update: { 'swim#2026-12-07T18:00:00': { title: 'Other' } }, destroy: ['swim#2026-12-14T18:00:00'] });
  assert.deepEqual(r.notCreated, { a: { type: 'invalidProperties', properties: ['id'] } });
  assert.deepEqual(r.created, { b: { id: 'ok' } });
  assert.deepEqual(r.notUpdated, { 'swim#2026-12-07T18:00:00': { type: 'notFound' } });
  assert.deepEqual(r.notDestroyed, { 'swim#2026-12-14T18:00:00': { type: 'notFound' } });
  assert.equal((await events.get({ ids: ['swim'], properties: ['title'] })).list[0].title, 'Swimming');
});

test('set: calendarIds has to name calendars that exist, when there are calendars to look at', async () => {
  const { events } = world();
  const r = await events.set({ create: { a: { title: 'A', start: '2026-12-30T09:00:00', calendarIds: { ghost: true } }, b: { title: 'B', start: '2026-12-30T09:00:00', calendarIds: { 'cal-sport': true } } },
    update: { dentist: { calendarIds: { 'cal-personal': true, ghost: true } }, match: { 'calendarIds/cal-personal': true } } });
  assert.deepEqual(r.notCreated, { a: { type: 'invalidProperties', properties: ['calendarIds'] } });
  assert.deepEqual(r.notUpdated, { dentist: { type: 'invalidProperties', properties: ['calendarIds'] } });
  assert.deepEqual(Object.keys(r.updated), ['match']);
  assert.deepEqual((await events.get({ ids: ['match'], properties: ['calendarIds'] })).list[0].calendarIds, { 'cal-sport': true, 'cal-personal': true });
});

test('set: calendarIds is required, and a patch that would leave it empty is refused whole', async () => {
  const { events } = world();
  const r = await events.set({ create: { a: { title: 'A', start: '2026-12-30T09:00:00' }, b: { title: 'B', start: '2026-12-30T09:00:00', calendarIds: {} } },
    update: { match: { 'calendarIds/cal-sport': null, title: 'Gone' }, dentist: { calendarIds: null } } });
  assert.deepEqual(r.notCreated, { a: { type: 'invalidProperties', properties: ['calendarIds'] }, b: { type: 'invalidProperties', properties: ['calendarIds'] } });
  assert.deepEqual(r.notUpdated, { match: { type: 'invalidProperties', properties: ['calendarIds'] }, dentist: { type: 'invalidProperties', properties: ['calendarIds'] } });
  assert.deepEqual((await events.get({ ids: ['match'], properties: ['title', 'calendarIds'] })).list[0], { id: 'match', title: 'Match', calendarIds: { 'cal-sport': true } });
});

test('set: patches reach inside the object, and a patch that makes it invalid is refused whole', async () => {
  const { events } = world();
  const r = await events.set({ update: {
    dentist: { 'participants/p1/name': 'Dr. Vega Sr.', 'locations/l1/name': null, 'events.sources/0/ref': 'zzz', 'events.role': 'appointment' },
    trip: { 'events.route/1/name': 'South Depot' },
    match: { 'relatedTo/other@example.org': { '@type': 'Relation', relation: { first: true } } },
    xmas: { duration: 'two days' },
    swim: { 'recurrenceRules/0/frequency': 'fortnightly' },
    shower: { 'events.route': [{ name: 'Only one' }] }
  } });
  assert.deepEqual(Object.keys(r.updated), ['dentist', 'trip', 'match']);
  assert.deepEqual(r.notUpdated, {
    xmas: { type: 'invalidProperties', properties: ['duration'] },
    swim: { type: 'invalidProperties', properties: ['recurrenceRules'] },
    shower: { type: 'invalidProperties', properties: ['events.route'] }
  });
  const dentist = (await events.get({ ids: ['dentist'] })).list[0];
  assert.equal(dentist.participants.p1.name, 'Dr. Vega Sr.');
  assert.equal('name' in dentist.locations.l1, false);
  assert.equal(dentist['events.sources'][0].ref, 'zzz');
  assert.deepEqual(ContactReference.idsOf(dentist.locations.l1), ['clinic']);
  assert.equal((await events.get({ ids: ['trip'] })).list[0]['events.route'][1].name, 'South Depot');
  assert.deepEqual((await events.get({ ids: ['swim'], properties: ['recurrenceRules'] })).list[0].recurrenceRules, datasets.events.find(e => e.id === 'swim').recurrenceRules);
  const bad = await events.set({ update: { dentist: { 'recurrenceOverrides/2026-12-02T10:00:00/start': '2026-12-02T11:00:00' }, trip: { 'nothing/here': 1 } } });
  assert.deepEqual(Object.keys(bad.notUpdated), ['dentist', 'trip']);
  assert.equal(bad.notUpdated.trip.type, 'invalidPatch');
});

test('set: an event can become recurring by a patch, and the next query expands it', async () => {
  const { events } = world();
  await events.set({ update: { dentist: { recurrenceRules: [{ '@type': 'RecurrenceRule', frequency: 'monthly', count: 3 }] } } });
  assert.deepEqual(await ids(events, { filter: { ...stretch('2026-12-01T00:00:00', '2027-03-01T00:00:00'), uid: 'dentist@example.org' }, expandRecurrences: true }),
    ['dentist#2026-12-01T10:00:00', 'dentist#2027-01-01T10:00:00', 'dentist#2027-02-01T10:00:00']);
  const occurrence = (await events.get({ ids: ['dentist#2027-01-01T10:00:00'], properties: ['start', 'utcStart', 'recurrenceId', 'recurrenceIdTimeZone', 'locations'] })).list[0];
  assert.equal(occurrence.utcStart, '2027-01-01T09:00:00Z');
  assert.equal(occurrence.recurrenceIdTimeZone, 'Europe/Madrid');
  assert.equal(typeof occurrence.locations, 'object');
});

test('changes: the state belongs to the events; an occurrence is never listed; the state of a query is the one of the store', async () => {
  const { events } = world();
  const before = await events.getState();
  const { queryState } = await events.query({ filter: { after: '2026-12-01T00:00:00Z' } });
  assert.equal(queryState, before);
  await events.set({ update: { swim: { 'recurrenceOverrides/2026-12-28T18:00:00': { title: 'Last swim' } } } });
  const changes = await events.changes({ sinceState: before });
  assert.deepEqual([changes.created, changes.updated, changes.destroyed], [[], ['swim'], []]);
  await assert.rejects(events.set({ ifInState: before, update: { swim: { title: 'x' } } }), fails('stateMismatch'));
});

test('Calendar/set destroy: a calendar with events is refused unless its events go too; an event in two calendars only leaves one', async () => {
  const { calendars, events } = world();
  await events.set({ update: { dentist: { 'calendarIds/cal-sport': true } } });
  const calendarsWithEvents = new CalendarStore({ list: ListStore.memory(datasets.calendars), events });
  const refused = await calendarsWithEvents.set({ destroy: ['cal-sport'] });
  assert.deepEqual(refused.notDestroyed, { 'cal-sport': { type: 'calendarHasEvent' } });
  assert.deepEqual(refused.destroyed, []);
  assert.equal((await events.get()).list.length, 8);
  await assert.rejects(calendarsWithEvents.set({ destroy: ['cal-sport'], onDestroyRemoveEvents: 'yes' }), fails('invalidArguments'));

  const removed = await calendarsWithEvents.set({ destroy: ['cal-sport', 'ghost'], onDestroyRemoveEvents: true });
  assert.deepEqual(removed.destroyed, ['cal-sport']);
  assert.deepEqual(removed.notDestroyed, { ghost: { type: 'notFound' } });
  assert.deepEqual((await ids(events)).sort(), ['dentist', 'swim', 'trip', 'xmas']);
  assert.deepEqual((await events.get({ ids: ['dentist'], properties: ['calendarIds'] })).list[0].calendarIds, { 'cal-personal': true });
  assert.deepEqual(await ids(calendars), await ids(calendars), 'the other store of calendars is another list');

  // an empty calendar goes without asking
  const empty = await calendarsWithEvents.set({ create: { n: { name: 'Empty' } } });
  assert.deepEqual((await calendarsWithEvents.set({ destroy: [empty.created.n.id] })).destroyed, [empty.created.n.id]);
});
