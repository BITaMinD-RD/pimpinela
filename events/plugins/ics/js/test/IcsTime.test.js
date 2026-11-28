import test from 'node:test';
import assert from 'node:assert/strict';
import { IcsTime } from '../IcsTime.js';
import { LocalDateTime } from 'pimpinela-events/LocalDateTime.js';

const wall = text => LocalDateTime.parse(text);

test('format: a zone gives a TZID, UTC a Z, no zone a floating time and an all-day event a date', () => {
  const start = wall('2026-12-30T09:05:00');
  assert.deepEqual(IcsTime.format(start, 'Europe/Madrid'), { value: '20261230T090500', params: { TZID: 'Europe/Madrid' } });
  assert.deepEqual(IcsTime.format(start, 'Etc/UTC'), { value: '20261230T090500Z', params: {} });
  assert.deepEqual(IcsTime.format(start, 'UTC'), { value: '20261230T090500Z', params: {} });
  assert.deepEqual(IcsTime.format(start, null), { value: '20261230T090500', params: {} });
  assert.deepEqual(IcsTime.format(wall('2026-12-30T00:00:00'), 'Europe/Madrid', true), { value: '20261230', params: { VALUE: 'DATE' } });
  assert.deepEqual(IcsTime.format(wall('2026-12-30T09:00:00.5'), null), { value: '20261230T090000', params: {} }, 'iCalendar has no fractions');
});

test('parse: the same four, and what is not a time is nothing', () => {
  assert.deepEqual(IcsTime.parse('20261230T090500', { TZID: 'Europe/Madrid' }), { wall: wall('2026-12-30T09:05:00'), zone: 'Europe/Madrid', allDay: false });
  assert.deepEqual(IcsTime.parse('20261230T090500Z'), { wall: wall('2026-12-30T09:05:00'), zone: 'Etc/UTC', allDay: false });
  assert.deepEqual(IcsTime.parse('20261230T090500'), { wall: wall('2026-12-30T09:05:00'), zone: null, allDay: false });
  assert.deepEqual(IcsTime.parse('20261230', { VALUE: 'DATE' }), { wall: wall('2026-12-30T00:00:00'), zone: null, allDay: true });
  assert.deepEqual(IcsTime.parse('20261230', { TZID: 'Europe/Madrid' }), { wall: wall('2026-12-30T00:00:00'), zone: null, allDay: true }, 'a date has no zone');
  for (const bad of ['', 'tomorrow', '20261330T090000', '20260230', '20261230T250000', '2026-12-30T09:00:00']) assert.equal(IcsTime.parse(bad), null, bad);
});

test('zoneOf: the names of the platform, the prefix some producers add, the location of a VTIMEZONE, the aliases of Outlook, and nothing for the rest', () => {
  assert.equal(IcsTime.zoneOf('Europe/Madrid'), 'Europe/Madrid');
  assert.equal(IcsTime.zoneOf('/mozilla.org/20050126_1/Europe/Madrid'), 'Europe/Madrid');
  assert.equal(IcsTime.zoneOf('Customized Time Zone', 'America/Bogota'), 'America/Bogota');
  assert.equal(IcsTime.zoneOf('W. Europe Standard Time'), 'Europe/Berlin');
  assert.equal(IcsTime.zoneOf('Nowhere Standard Time'), null);
  assert.deepEqual(IcsTime.parse('20261230T090000', { TZID: 'Nowhere Standard Time' }), { wall: wall('2026-12-30T09:00:00'), zone: null, allDay: false, tzid: 'Nowhere Standard Time' });
});

test('UTC instants: JSCalendar and iCalendar texts, both ways, and nothing for anything else', () => {
  assert.equal(IcsTime.formatUtc('2026-12-01T10:00:00Z'), '20261201T100000Z');
  assert.equal(IcsTime.parseUtc('20261201T100000Z'), '2026-12-01T10:00:00Z');
  assert.equal(IcsTime.parseUtc('20261201T100000'), null);
  assert.equal(IcsTime.formatUtc('2026-12-01T10:00:00'), null);
});

test('wallIn: the same wall time in the zone it is read in, and through the instant in another', () => {
  const noon = { wall: wall('2026-12-30T12:00:00'), zone: 'Etc/UTC', allDay: false };
  assert.equal(IcsTime.wallIn(noon, 'Europe/Madrid'), wall('2026-12-30T13:00:00'));
  assert.equal(IcsTime.wallIn(noon, 'Etc/UTC'), noon.wall);
  assert.equal(IcsTime.wallIn(noon, 'UTC'), noon.wall);
  assert.equal(IcsTime.wallIn(noon, null), noon.wall, 'a floating time has no other reading');
  const madrid = { wall: wall('2026-07-01T12:00:00'), zone: 'Europe/Madrid', allDay: false };
  assert.equal(IcsTime.wallIn(madrid, 'Etc/UTC'), wall('2026-07-01T10:00:00'));
  assert.equal(IcsTime.wallIn({ wall: wall('2026-07-01T00:00:00'), zone: null, allDay: true }, 'Europe/Madrid'), wall('2026-07-01T00:00:00'));
});

test('end and between: days are nominal and the rest is exact, in a zone with a clock change and without one', () => {
  const day = wall('2027-03-27T09:00:00');   // the clocks of Europe/Madrid go forward on the 28th
  assert.equal(IcsTime.end(day, 'Europe/Madrid', 'P1D'), wall('2027-03-28T09:00:00'), 'the same hour the next day, though it has 23 hours');
  assert.equal(IcsTime.between(day, wall('2027-03-28T09:00:00'), 'Europe/Madrid'), 'P1D');
  const late = wall('2027-03-27T22:00:00');
  assert.equal(IcsTime.end(late, 'Europe/Madrid', 'PT7H'), wall('2027-03-28T06:00:00'), '7 exact hours, 8 on the wall');
  assert.equal(IcsTime.between(late, wall('2027-03-28T06:00:00'), 'Europe/Madrid'), 'PT7H');
  assert.equal(IcsTime.end(wall('2026-12-30T09:00:00'), null, 'P1DT2H30M'), wall('2026-12-31T11:30:00'));
  assert.equal(IcsTime.between(wall('2026-12-30T09:00:00'), wall('2026-12-31T11:30:00'), null), 'P1DT2H30M');
  assert.equal(IcsTime.between(wall('2026-12-30T09:00:00'), wall('2026-12-30T09:00:00'), 'Etc/UTC'), 'PT0S');
  assert.equal(IcsTime.between(wall('2026-12-30T09:00:00'), wall('2026-12-30T08:00:00'), null), null);
  assert.equal(IcsTime.end(day, null, 'soon'), null);
  assert.equal(IcsTime.end(day, null, 'P1W'), wall('2027-04-03T09:00:00'));
});

test('days and durationText: whole days of dates, and the canonical text of a duration', () => {
  assert.equal(IcsTime.days(wall('2026-12-30T00:00:00'), wall('2027-01-02T00:00:00')), 'P3D');
  assert.equal(IcsTime.days(wall('2026-12-30T00:00:00'), wall('2026-12-29T00:00:00')), null);
  assert.equal(IcsTime.durationText({ days: 0, ms: 5400000 }), 'PT1H30M');
  assert.equal(IcsTime.durationText({ days: 2, ms: 0 }), 'P2D');
  assert.equal(IcsTime.durationText({ days: 0, ms: 0 }), 'PT0S');
  assert.equal(IcsTime.durationText({ days: 0, ms: 45000 }), 'PT45S');
});
