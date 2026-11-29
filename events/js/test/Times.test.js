import test from 'node:test';
import assert from 'node:assert/strict';
import { Times } from '../Times.js';
import { LocalDateTime } from '../LocalDateTime.js';

const at = text => LocalDateTime.parseUtc(text);
const span = (event, zone) => {
  const found = Times.span(event, zone);
  return found && [LocalDateTime.formatUtc(found.start), LocalDateTime.formatUtc(found.end)];
};

test('span: a start and a duration, in the zone of the event', () => {
  assert.deepEqual(span({ start: '2026-12-01T10:00:00', timeZone: 'Europe/Madrid', duration: 'PT1H' }), ['2026-12-01T09:00:00Z', '2026-12-01T10:00:00Z']);
  assert.deepEqual(span({ start: '2026-07-01T10:00:00', timeZone: 'Europe/Madrid', duration: 'PT1H30M' }), ['2026-07-01T08:00:00Z', '2026-07-01T09:30:00Z']);
});

test('span: a start alone, or an end alone, is an instant; so is PT0S', () => {
  assert.deepEqual(span({ start: '2026-12-01T10:00:00', timeZone: 'Europe/Madrid' }), ['2026-12-01T09:00:00Z', '2026-12-01T09:00:00Z']);
  assert.deepEqual(span({ start: '2026-12-01T10:00:00', timeZone: 'UTC', duration: 'PT0S' }), ['2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z']);
  assert.deepEqual(span({ 'events.end': '2026-12-01T10:00:00', timeZone: 'Europe/Madrid' }), ['2026-12-01T09:00:00Z', '2026-12-01T09:00:00Z']);
});

test('span: an end and a duration give the start backwards', () => {
  assert.deepEqual(span({ 'events.end': '2026-12-20T22:00:00', timeZone: 'Europe/Madrid', duration: 'PT3H' }), ['2026-12-20T18:00:00Z', '2026-12-20T21:00:00Z']);
});

test('span: a floating event, or one that cannot be read, has none', () => {
  assert.equal(Times.span({ duration: 'PT30M' }), null);
  assert.equal(Times.span({}), null);
  assert.equal(Times.span({ start: 'tomorrow', duration: 'PT30M' }), null);
  assert.equal(Times.span({ start: '2026-12-01T10:00:00', duration: 'soon' }), null);
});

test('span: with no zone the event is read in the one it is given, UTC by default; an all-day event is whole days', () => {
  const xmas = { start: '2026-12-24T00:00:00', timeZone: null, showWithoutTime: true, duration: 'P2D' };
  assert.deepEqual(span(xmas), ['2026-12-24T00:00:00Z', '2026-12-26T00:00:00Z']);
  assert.deepEqual(span(xmas, 'Europe/Madrid'), ['2026-12-23T23:00:00Z', '2026-12-25T23:00:00Z']);
  assert.deepEqual(span({ start: '2026-12-24T00:00:00', showWithoutTime: true, duration: 'P1D' }, 'Europe/Madrid'), ['2026-12-23T23:00:00Z', '2026-12-24T23:00:00Z']);
  assert.deepEqual(span({ start: '2026-12-24T00:00:00', timeZone: 'Asia/Tokyo', duration: 'P1D' }, 'Europe/Madrid'), ['2026-12-23T15:00:00Z', '2026-12-24T15:00:00Z']);
});

test('span: days are nominal and hours are exact across a clock change', () => {
  // Madrid, the night the clocks go back (2026-10-25, 03:00 to 02:00): P1D is one calendar day (25 hours), PT24H are 24
  assert.deepEqual(span({ start: '2026-10-25T00:00:00', timeZone: 'Europe/Madrid', duration: 'P1D' }), ['2026-10-24T22:00:00Z', '2026-10-25T23:00:00Z']);
  assert.deepEqual(span({ start: '2026-10-25T00:00:00', timeZone: 'Europe/Madrid', duration: 'PT24H' }), ['2026-10-24T22:00:00Z', '2026-10-25T22:00:00Z']);
  // backwards, the same: an end at midnight after that day minus P1D
  assert.deepEqual(span({ 'events.end': '2026-10-26T00:00:00', timeZone: 'Europe/Madrid', duration: 'P1D' }), ['2026-10-24T22:00:00Z', '2026-10-25T23:00:00Z']);
});

test('inStretch: half open; an event with a length needs to overlap, one with none needs its instant inside; a floating one is never in', () => {
  const [a, b] = [at('2026-12-06T16:00:00Z'), at('2026-12-06T17:45:00Z')];
  const long = { start: a, end: b };
  assert.equal(Times.inStretch(long, at('2026-12-06T15:30:00Z'), a), false, 'ends as it starts');
  assert.equal(Times.inStretch(long, at('2026-12-06T15:30:00Z'), a + 1), true);
  assert.equal(Times.inStretch(long, b, b + 1000), false, 'starts as it ends');
  assert.equal(Times.inStretch(long, b - 1, b + 1000), true);
  assert.equal(Times.inStretch(long, undefined, undefined), true);
  const instant = { start: a, end: a };
  assert.equal(Times.inStretch(instant, a, a + 1), true, 'the start of the stretch is in');
  assert.equal(Times.inStretch(instant, a - 1, a), false, 'the end is out');
  assert.equal(Times.inStretch(instant, a + 1), false);
  assert.equal(Times.inStretch(null, undefined, undefined), false);
});

test('span: the fallback zone can be null, the clock of the device, for an event with no zone or all day', () => {
  const before = process.env.TZ;
  process.env.TZ = 'Europe/Madrid';
  try {
    assert.deepEqual(span({ start: '2026-12-01T10:00:00', duration: 'PT1H' }, null), ['2026-12-01T09:00:00Z', '2026-12-01T10:00:00Z']);
    assert.deepEqual(span({ start: '2026-07-01T10:00:00', duration: 'PT1H' }, null), ['2026-07-01T08:00:00Z', '2026-07-01T09:00:00Z']);
    assert.deepEqual(span({ start: '2026-12-01T00:00:00', showWithoutTime: true, timeZone: null, duration: 'P2D' }, null), ['2026-11-30T23:00:00Z', '2026-12-02T23:00:00Z']);
    assert.deepEqual(span({ 'events.end': '2026-12-20T22:00:00', duration: 'PT3H' }, null), ['2026-12-20T18:00:00Z', '2026-12-20T21:00:00Z']);
    assert.deepEqual(span({ start: '2026-12-01T10:00:00', timeZone: 'America/New_York', duration: 'PT1H' }, null), ['2026-12-01T15:00:00Z', '2026-12-01T16:00:00Z'], 'an event with a zone keeps it');
    assert.deepEqual(span({ start: '2026-12-01T10:00:00', duration: 'PT1H' }, 'Asia/Tokyo'), ['2026-12-01T01:00:00Z', '2026-12-01T02:00:00Z'], 'a named fallback');
    assert.deepEqual(span({ start: '2026-12-01T10:00:00', duration: 'PT1H' }), ['2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z'], 'UTC by default');
  } finally {
    if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
  }
});
