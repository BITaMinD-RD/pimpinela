import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalDateTime } from '../LocalDateTime.js';
import { Duration } from '../Duration.js';
import { Zone } from '../Zone.js';

const wall = text => LocalDateTime.parse(text);
const instant = text => LocalDateTime.parseUtc(text);

test('LocalDateTime: only real dates and times without a zone are read, and they are written back the same', () => {
  for (const text of ['2026-12-30T09:00:00', '2024-02-29T23:59:59', '2026-12-30T09:00:00.5', '0001-01-01T00:00:00']) {
    assert.notEqual(wall(text), null, text);
    assert.equal(LocalDateTime.format(wall(text)), text);
  }
  assert.equal(LocalDateTime.format(wall('2026-12-30T09:00:00.120')), '2026-12-30T09:00:00.12');
  for (const text of ['tomorrow', '2026-12-30', '2026-12-30T09:00', '2026-02-30T09:00:00', '2026-13-01T00:00:00', '2026-12-30T24:00:00', '2026-12-30T09:00:00Z', '2026-12-30 09:00:00', '0000-01-01T00:00:00', null, 5]) {
    assert.equal(wall(text), null, String(text));
  }
  assert.equal(wall('2025-02-29T00:00:00'), null);
  assert.equal(wall('2026-12-31T00:00:00') - wall('2026-12-30T00:00:00'), LocalDateTime.DAY);
});

test('LocalDateTime: an instant needs the Z and is written with it', () => {
  assert.equal(instant('2026-12-30T08:00:00Z'), Date.UTC(2026, 11, 30, 8));
  assert.equal(LocalDateTime.formatUtc(Date.UTC(2026, 11, 30, 8)), '2026-12-30T08:00:00Z');
  assert.equal(instant('2026-12-30T08:00:00'), null);
  assert.equal(instant('2026-12-30T08:00:00+01:00'), null);
});

test('Duration: JSCalendar durations, told apart in nominal days and exact time; no sign unless it is asked for', () => {
  assert.deepEqual(Duration.parse('PT1H30M'), { negative: false, days: 0, ms: 5400000 });
  assert.deepEqual(Duration.parse('P2W'), { negative: false, days: 14, ms: 0 });
  assert.deepEqual(Duration.parse('P1DT12H'), { negative: false, days: 1, ms: 43200000 });
  assert.deepEqual(Duration.parse('PT0S'), { negative: false, days: 0, ms: 0 });
  assert.deepEqual(Duration.parse('PT1.5S'), { negative: false, days: 0, ms: 1500 });
  assert.deepEqual(Duration.parse('-PT15M', { signed: true }), { negative: true, days: 0, ms: 900000 });
  for (const text of ['-PT15M', 'P', 'PT', 'P1DT', '1H', 'PT1H1D', 'P1.5D', '', null, 3]) assert.equal(Duration.parse(text), null, String(text));
  assert.equal(Duration.isValid('PT1H'), true);
  assert.equal(Duration.isValid('1 hour'), false);
});

test('Zone: the platform database says what is a zone and what the offset is', () => {
  assert.equal(Zone.isKnown('Europe/Madrid'), true);
  assert.equal(Zone.isKnown('UTC'), true);
  assert.equal(Zone.isKnown('Mars/Olympus'), false);
  assert.equal(Zone.isKnown(''), false);
  assert.equal(Zone.isKnown(null), false);
  assert.equal(Zone.offsetAt('Europe/Madrid', instant('2026-12-01T09:00:00Z')), 3600000);
  assert.equal(Zone.offsetAt('Europe/Madrid', instant('2026-07-01T09:00:00Z')), 7200000);
  assert.equal(Zone.offsetAt('America/New_York', instant('2026-12-01T09:00:00Z')), -5 * 3600000);
  assert.equal(Zone.offsetAt('Asia/Kolkata', instant('2026-12-01T09:00:00Z')), 5.5 * 3600000);
});

test('Zone: a wall time becomes an instant and back, in winter and in summer', () => {
  assert.equal(Zone.toInstant('Europe/Madrid', wall('2026-12-01T10:00:00')), instant('2026-12-01T09:00:00Z'));
  assert.equal(Zone.toInstant('Europe/Madrid', wall('2026-07-01T10:00:00')), instant('2026-07-01T08:00:00Z'));
  assert.equal(Zone.toInstant('UTC', wall('2026-07-01T10:00:00')), instant('2026-07-01T10:00:00Z'));
  assert.equal(LocalDateTime.format(Zone.toWall('Europe/Madrid', instant('2026-12-01T09:00:00Z'))), '2026-12-01T10:00:00');
  assert.equal(LocalDateTime.format(Zone.toWall('Pacific/Auckland', instant('2026-12-01T09:00:00Z'))), '2026-12-01T22:00:00');
});

test('Zone: the hour that does not exist uses the offset from before the change, and the one that happens twice is the first', () => {
  // Europe/Madrid, 2026: the clocks go forward on March 29 at 02:00 (to 03:00) and back on October 25 at 03:00 (to 02:00)
  assert.equal(Zone.toInstant('Europe/Madrid', wall('2026-03-29T02:30:00')), instant('2026-03-29T01:30:00Z'));
  assert.equal(Zone.toInstant('Europe/Madrid', wall('2026-10-25T02:30:00')), instant('2026-10-25T00:30:00Z'));
  assert.equal(Zone.toInstant('Europe/Madrid', wall('2026-10-25T03:30:00')), instant('2026-10-25T02:30:00Z'));
  assert.equal(Zone.toInstant('Europe/Madrid', wall('2026-03-29T03:30:00')), instant('2026-03-29T01:30:00Z'));
});
