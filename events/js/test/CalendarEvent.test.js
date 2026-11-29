import test from 'node:test';
import assert from 'node:assert/strict';
import { CalendarEvent } from '../CalendarEvent.js';
import { ContactReference } from '../ContactReference.js';

const ok = { id: 'e', '@type': 'Event', title: 'Checkup', start: '2026-12-30T09:00:00', timeZone: 'Europe/Madrid', duration: 'PT30M', calendarIds: { 'cal-personal': true } };
const cal = { calendarIds: { c: true } };
const check = (changes, before, options) => CalendarEvent.check({ ...ok, ...changes }, before, options);

test('check: a whole event passes, and so do the other combinations of time that MODEL 2.3 allows', () => {
  assert.deepEqual(CalendarEvent.check(ok), []);
  assert.deepEqual(check({ duration: undefined }), [], 'a start alone');
  assert.deepEqual(CalendarEvent.check({ id: 'f', ...cal, duration: 'PT30M' }), [], 'floating');
  assert.deepEqual(CalendarEvent.check({ id: 'f', ...cal, 'events.end': '2026-12-20T22:00:00', duration: 'PT3H' }), [], 'anchored on its end, with a length');
  assert.deepEqual(CalendarEvent.check({ id: 'f', ...cal, 'events.end': '2026-12-20T22:00:00' }), [], 'anchored on its end');
  assert.deepEqual(CalendarEvent.check({ id: 'f', ...cal, start: '2026-12-30T09:00:00', timeZone: null, showWithoutTime: true, duration: 'P2D' }), []);
});

test('check: the combinations of time that are refused name the properties, in the order of the spec', () => {
  assert.deepEqual(CalendarEvent.check({ id: 'f', ...cal, title: 'x' }), ['start', 'duration', 'events.end']);
  assert.deepEqual(check({ 'events.end': '2026-12-30T10:00:00' }), ['events.end']);
  assert.deepEqual(check({ 'events.end': '2026-12-30T10:00:00', duration: undefined }), ['events.end']);
  assert.deepEqual(check({ start: 'tomorrow' }), ['start']);
  assert.deepEqual(check({ duration: '1h' }), ['duration']);
  assert.deepEqual(check({ duration: '-PT1H' }), ['duration']);
  assert.deepEqual(check({ 'events.end': 'later', start: undefined }), ['events.end']);
  assert.deepEqual(check({ timeZone: 'Mars/Olympus' }), ['timeZone']);
  assert.deepEqual(check({ start: '2026-02-30T09:00:00' }), ['start']);
});

test('check: a recurrence needs a start; and a rule the store does not understand is refused', () => {
  const rule = { '@type': 'RecurrenceRule', frequency: 'daily' };
  assert.deepEqual(CalendarEvent.check({ id: 'f', ...cal, duration: 'PT1H', recurrenceRules: [rule] }), ['recurrenceRules']);
  assert.deepEqual(CalendarEvent.check({ id: 'f', ...cal, duration: 'PT1H', recurrenceOverrides: { '2026-12-30T09:00:00': {} } }), ['recurrenceOverrides']);
  assert.deepEqual(CalendarEvent.check({ id: 'f', ...cal, duration: 'PT1H', recurrenceRules: [] }), []);
  assert.deepEqual(check({ recurrenceRules: [rule], recurrenceOverrides: { '2026-12-31T09:00:00': { excluded: true } } }), []);
  assert.deepEqual(check({ recurrenceRules: [{ frequency: 'daily', rscale: 'hebrew' }] }), ['recurrenceRules']);
  assert.deepEqual(check({ recurrenceRules: [rule], excludedRecurrenceRules: [{ frequency: 'daily', skip: 'forward' }] }), ['excludedRecurrenceRules']);
  assert.deepEqual(check({ recurrenceOverrides: { tomorrow: { excluded: true } } }), ['recurrenceOverrides']);
});

test('check: JSCalendar properties are checked by type; the unknown ones are refused, those with a dot of another owner are kept, and the events. ones must be known', () => {
  assert.deepEqual(check({ colour: 'red' }), ['colour']);
  assert.deepEqual(check({ 'events.colour': 'red' }), ['events.colour']);
  assert.deepEqual(check({ 'events.gap': 'PT0S' }), ['events.gap'], 'only inside a relation');
  assert.deepEqual(check({ 'calendar.pinned': true, 'calendar.kind': { deep: [1, 2] }, 'x.y': null }), []);
  assert.deepEqual(check({ '@type': 'Task' }), ['@type']);
  assert.deepEqual(check({ title: 5, description: [], keywords: { a: false }, priority: 12, privacy: 'friends', useDefaultAlerts: 'yes', locations: [] }), ['title', 'description', 'keywords', 'priority', 'privacy', 'useDefaultAlerts', 'locations']);
  assert.deepEqual(check({ description: 'Bring the card', keywords: { a: true }, priority: 3, privacy: 'private', alerts: { a1: { trigger: { offset: '-PT15M' } } }, participants: { p1: { name: 'Vega' } }, status: 'tentative' }), []);
  assert.deepEqual(check({ 'events.role': 'core', 'events.type': 'SportsEvent', 'events.pinned': true, 'events.sources': [{ provider: 'ics', ref: 'abc' }, { provider: 'survey' }] }), []);
  assert.deepEqual(check({ 'events.sources': [{ ref: 'abc' }] }), ['events.sources']);
});

test('check: a route needs two places or more; a stay is only in locations', () => {
  const airport = { '@type': 'Location', name: 'Airport' };
  assert.deepEqual(check({ 'events.route': [airport] }), ['events.route']);
  assert.deepEqual(check({ 'events.route': [airport, { name: 'Depot', links: { k1: ContactReference.link('depot') } }] }), []);
  assert.deepEqual(check({ 'events.route': [] }), ['events.route']);
});

test('check: what only the store sets cannot be sent or changed, and a # is not allowed in an id', () => {
  assert.deepEqual(check({ utcStart: '2026-12-30T08:00:00Z' }), ['utcStart']);
  assert.deepEqual(check({ created: '2026-12-30T08:00:00Z' }), ['created']);
  assert.deepEqual(check({ recurrenceId: '2026-12-30T09:00:00' }), ['recurrenceId']);
  assert.deepEqual(check({ baseEventId: 'x' }), ['baseEventId']);
  const before = { ...ok, created: '2026-12-01T00:00:00Z', updated: '2026-12-01T00:00:00Z' };
  assert.deepEqual(CalendarEvent.check({ ...before, title: 'New' }, before), [], 'what it already had is not a change');
  assert.deepEqual(CalendarEvent.check({ ...before, updated: '2026-12-02T00:00:00Z' }, before), ['updated']);
  assert.deepEqual(CalendarEvent.check({ ...before, created: undefined }, before), ['created']);
  assert.deepEqual(CalendarEvent.check({ ...ok, id: 'a#b' }), ['id']);
});

test('check: calendarIds is a map of true with at least one calendar, which has to exist if the store knows them', () => {
  assert.deepEqual(check({ calendarIds: {} }), ['calendarIds']);
  assert.deepEqual(check({ calendarIds: { a: false } }), ['calendarIds']);
  assert.deepEqual(check({ calendarIds: ['a'] }), ['calendarIds']);
  assert.deepEqual(check({ calendarIds: undefined }), ['calendarIds'], 'an event is always in a calendar');
  assert.deepEqual(CalendarEvent.check({ id: 'f', title: 'x', start: '2026-12-30T09:00:00' }), ['calendarIds']);
  assert.deepEqual(check({}, undefined, { calendars: new Set(['cal-personal', 'cal-sport']) }), []);
  assert.deepEqual(check({ calendarIds: { 'cal-personal': true, ghost: true } }, undefined, { calendars: new Set(['cal-personal']) }), ['calendarIds']);
  assert.deepEqual(check({ calendarIds: { ghost: true } }), [], 'without the calendars to look at, it is not checked');
});

test('prepare: the uid is the id if there is none, the type is Event, created is set once and updated on every write', () => {
  const made = CalendarEvent.prepare({ id: 'e', title: 'x', start: '2026-12-30T09:00:00' }, undefined, '2026-12-01T10:00:00Z');
  assert.deepEqual(made, { '@type': 'Event', id: 'e', title: 'x', start: '2026-12-30T09:00:00', uid: 'e', created: '2026-12-01T10:00:00Z', updated: '2026-12-01T10:00:00Z' });
  const changed = CalendarEvent.prepare({ ...made, title: 'y' }, made, '2026-12-02T10:00:00Z');
  assert.equal(changed.created, '2026-12-01T10:00:00Z');
  assert.equal(changed.updated, '2026-12-02T10:00:00Z');
  assert.equal(CalendarEvent.prepare({ id: 'e', uid: 'mine@example.org' }, undefined, '2026-12-01T10:00:00Z').uid, 'mine@example.org');
  assert.match(CalendarEvent.prepare({ id: 'e' }).updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  // an event that was loaded with no created does not get one when it is changed
  assert.equal('created' in CalendarEvent.prepare({ id: 'e' }, { id: 'e' }, '2026-12-02T10:00:00Z'), false);
});

test('ContactReference: the link that refers to an entry, the ids found in a place and in a list of places', () => {
  assert.deepEqual(ContactReference.link('depot'), { '@type': 'Link', href: 'urn:pim:contacts:depot', rel: 'describedby', contentType: 'application/jscontact+json' });
  const place = { name: 'North Depot', links: { k1: ContactReference.link('depot'), k2: { href: 'https://example.org', rel: 'related' }, k3: { href: 'urn:pim:contacts:other', rel: 'alternate' } } };
  assert.deepEqual(ContactReference.idsOf(place), ['depot']);
  assert.deepEqual(ContactReference.idsOf({ name: 'Airport' }), []);
  assert.equal(ContactReference.includes({ l1: place }, 'depot'), true);
  assert.equal(ContactReference.includes([{ name: 'Airport' }, place], 'depot'), true);
  assert.equal(ContactReference.includes({ l1: place }, 'other'), false);
  assert.equal(ContactReference.includes(undefined, 'depot'), false);
});
