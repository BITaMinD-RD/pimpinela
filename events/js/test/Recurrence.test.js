import test from 'node:test';
import assert from 'node:assert/strict';
import { Recurrence } from '../Recurrence.js';
import { Occurrence } from '../Occurrence.js';
import { LocalDateTime } from '../LocalDateTime.js';

const wall = text => LocalDateTime.parse(text);
const event = (start, rule, more = {}) => ({ id: 'e', uid: 'e@example.org', start, timeZone: 'Europe/Madrid', duration: 'PT1H', recurrenceRules: [{ '@type': 'RecurrenceRule', ...rule }], ...more });
const day = text => text.slice(0, 10);
const days = (e, window) => Recurrence.ids(e, window).map(day);

test('check: what is understood, and why the rest is not', () => {
  assert.equal(Recurrence.check({ frequency: 'weekly', count: 5 }), null);
  assert.equal(Recurrence.check({ '@type': 'RecurrenceRule', frequency: 'monthly', byDay: [{ day: 'mo', nthOfPeriod: -1 }], until: '2027-01-01T00:00:00' }), null);
  assert.equal(Recurrence.check({ frequency: 'yearly', byMonth: ['12'], byDay: [{ day: 'su', nthOfPeriod: 1 }] }), null);
  const refused = {
    'frequency "hourly" is not supported (daily, weekly, monthly and yearly are)': { frequency: 'hourly' },
    'bySetPosition is not supported in a monthly rule': { frequency: 'monthly', byDay: [{ day: 'mo' }], bySetPosition: [-1] },
    'byHour is not supported in a daily rule': { frequency: 'daily', byHour: [9] },
    'byYearDay is not supported in a yearly rule': { frequency: 'yearly', byYearDay: [100] },
    'byMonthDay is not supported in a weekly rule': { frequency: 'weekly', byMonthDay: [1] },
    'count and until cannot both be there': { frequency: 'daily', count: 2, until: '2027-01-01T00:00:00' },
    'rscale "hebrew" is not supported (gregorian is)': { frequency: 'daily', rscale: 'hebrew' },
    'skip "forward" is not supported (omit is)': { frequency: 'monthly', skip: 'forward' },
    'nthOfPeriod is not supported in a weekly rule': { frequency: 'weekly', byDay: [{ day: 'mo', nthOfPeriod: 1 }] },
    'byDay in a yearly rule is only supported with byMonth': { frequency: 'yearly', byDay: [{ day: 'mo' }] },
    'interval must be a whole number from 1': { frequency: 'daily', interval: 0 },
    'count must be a whole number from 1': { frequency: 'daily', count: 1.5 },
    'until must be a LocalDateTime': { frequency: 'daily', until: '2027-01-01' },
    'byMonth must be a list of months, "1" to "12"': { frequency: 'yearly', byMonth: ['6L'] }
  };
  for (const [why, rule] of Object.entries(refused)) assert.equal(Recurrence.check(rule), why);
  assert.match(Recurrence.check(null), /object/);
});

test('ids: weekly with a count; the start is the first one, and an excluded one still counts', () => {
  const swim = event('2026-11-30T18:00:00', { frequency: 'weekly', count: 5 }, { recurrenceOverrides: { '2026-12-14T18:00:00': { excluded: true } } });
  assert.deepEqual(Recurrence.ids(swim), ['2026-11-30T18:00:00', '2026-12-07T18:00:00', '2026-12-21T18:00:00', '2026-12-28T18:00:00']);
});

test('ids: a window leaves out what is before and after it, without changing what a count means', () => {
  const daily = event('2026-01-01T09:00:00', { frequency: 'daily' });
  assert.deepEqual(days(daily, { from: wall('2026-12-30T00:00:00'), to: wall('2027-01-02T10:00:00') }), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  const counted = event('2026-01-01T09:00:00', { frequency: 'daily', count: 10 });
  assert.deepEqual(days(counted, { from: wall('2026-01-09T00:00:00') }), ['2026-01-09', '2026-01-10']);
  assert.deepEqual(days(counted, { to: wall('2026-01-03T10:00:00') }), ['2026-01-01', '2026-01-02', '2026-01-03']);
});

test('ids: an unbounded rule with an open window is refused, and so is a rule that is not understood', () => {
  assert.throws(() => Recurrence.ids(event('2026-01-01T09:00:00', { frequency: 'daily' })), { type: 'tooManyOccurrences' });
  assert.throws(() => Recurrence.ids(event('2026-01-01T09:00:00', { frequency: 'hourly' })), error => error.type === 'unsupportedFilter' && /hourly/.test(error.message));
});

test('ids: interval, and until included', () => {
  const e = event('2026-12-01T09:00:00', { frequency: 'daily', interval: 3, until: '2026-12-10T09:00:00' });
  assert.deepEqual(days(e), ['2026-12-01', '2026-12-04', '2026-12-07', '2026-12-10']);
  assert.deepEqual(days(event('2026-12-01T09:00:00', { frequency: 'daily', interval: 3, until: '2026-12-10T08:59:59' })), ['2026-12-01', '2026-12-04', '2026-12-07']);
});

test('ids: weekly with days of the week, every other week, with its first day of the week', () => {
  // 2026-12-02 is a Wednesday
  const mwf = event('2026-12-02T09:00:00', { frequency: 'weekly', byDay: [{ day: 'fr' }, { day: 'we' }, { day: 'mo' }], count: 6 });
  assert.deepEqual(days(mwf), ['2026-12-02', '2026-12-04', '2026-12-07', '2026-12-09', '2026-12-11', '2026-12-14']);
  const other = event('2026-12-02T09:00:00', { frequency: 'weekly', interval: 2, byDay: [{ day: 'we' }, { day: 'su' }], count: 4 });
  assert.deepEqual(days(other), ['2026-12-02', '2026-12-06', '2026-12-16', '2026-12-20']);
  // with Sunday as the first day, the Sunday that comes after the Wednesday is in the next week, which is skipped
  const sunday = event('2026-12-02T09:00:00', { frequency: 'weekly', interval: 2, firstDayOfWeek: 'su', byDay: [{ day: 'we' }, { day: 'su' }], count: 4 });
  assert.deepEqual(days(sunday), ['2026-12-02', '2026-12-13', '2026-12-16', '2026-12-27']);
});

test('ids: monthly on a day, on the last day, on the nth weekday, and a day that some months do not have', () => {
  assert.deepEqual(days(event('2026-01-31T09:00:00', { frequency: 'monthly', count: 4 })), ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31']);
  assert.deepEqual(days(event('2026-01-15T09:00:00', { frequency: 'monthly', byMonthDay: [-1], count: 4 })), ['2026-01-15', '2026-01-31', '2026-02-28', '2026-03-31']);
  // the second Tuesday and the last Friday
  assert.deepEqual(days(event('2026-12-08T09:00:00', { frequency: 'monthly', byDay: [{ day: 'tu', nthOfPeriod: 2 }], count: 3 })), ['2026-12-08', '2027-01-12', '2027-02-09']);
  assert.deepEqual(days(event('2026-12-25T09:00:00', { frequency: 'monthly', byDay: [{ day: 'fr', nthOfPeriod: -1 }], count: 3 })), ['2026-12-25', '2027-01-29', '2027-02-26']);
  // every Monday of the month, only those that are the 1st to the 7th
  assert.deepEqual(days(event('2026-12-07T09:00:00', { frequency: 'monthly', byDay: [{ day: 'mo' }], byMonthDay: [1, 2, 3, 4, 5, 6, 7], count: 3 })), ['2026-12-07', '2027-01-04', '2027-02-01']);
  assert.deepEqual(days(event('2026-12-07T09:00:00', { frequency: 'monthly', interval: 5, count: 3 })), ['2026-12-07', '2027-05-07', '2027-10-07']);
});

test('ids: yearly on the day of the start, on some months, and on the nth weekday of a month', () => {
  assert.deepEqual(days(event('2024-02-29T09:00:00', { frequency: 'yearly', count: 3 })), ['2024-02-29', '2028-02-29', '2032-02-29']);
  assert.deepEqual(days(event('2026-03-10T09:00:00', { frequency: 'yearly', byMonth: ['3', '9'], count: 4 })), ['2026-03-10', '2026-09-10', '2027-03-10', '2027-09-10']);
  assert.deepEqual(days(event('2026-11-26T09:00:00', { frequency: 'yearly', byMonth: ['11'], byDay: [{ day: 'th', nthOfPeriod: 4 }], count: 3 })), ['2026-11-26', '2027-11-25', '2028-11-23']);
});

test('ids: daily with limits (days of the week, of the month, months)', () => {
  assert.deepEqual(days(event('2026-12-04T09:00:00', { frequency: 'daily', byDay: [{ day: 'fr' }, { day: 'mo' }], count: 4 })), ['2026-12-04', '2026-12-07', '2026-12-11', '2026-12-14']);
  assert.deepEqual(days(event('2026-12-01T09:00:00', { frequency: 'daily', byMonthDay: [1, -1], until: '2027-02-28T09:00:00' })), ['2026-12-01', '2026-12-31', '2027-01-01', '2027-01-31', '2027-02-01', '2027-02-28']);
  assert.deepEqual(days(event('2026-12-30T09:00:00', { frequency: 'daily', byMonth: ['1'], count: 3 })), ['2026-12-30', '2027-01-01', '2027-01-02']);
});

test('ids: the hour stays the same across a clock change, because the times are wall times', () => {
  const e = event('2026-10-24T18:00:00', { frequency: 'daily', count: 3 });
  assert.deepEqual(Recurrence.ids(e), ['2026-10-24T18:00:00', '2026-10-25T18:00:00', '2026-10-26T18:00:00']);
});

test('ids: excludedRecurrenceRules take times out, and a key of the overrides that the rules do not give adds one', () => {
  const e = event('2026-12-01T09:00:00', { frequency: 'daily', count: 6 }, {
    excludedRecurrenceRules: [{ frequency: 'weekly', byDay: [{ day: 'sa' }, { day: 'su' }] }],
    recurrenceOverrides: { '2026-12-20T10:30:00': { title: 'Extra' }, '2026-12-03T09:00:00': { excluded: true } }
  });
  assert.deepEqual(Recurrence.ids(e, { to: wall('2026-12-31T00:00:00') }), ['2026-12-01T09:00:00', '2026-12-02T09:00:00', '2026-12-04T09:00:00', '2026-12-20T10:30:00']);
});

test('ids: with no rules the start is the only time, and the overrides add the others', () => {
  const e = { id: 'e', start: '2026-12-01T09:00:00', recurrenceOverrides: { '2026-12-10T09:00:00': {} } };
  assert.equal(Recurrence.isRecurring(e), true);
  assert.deepEqual(Recurrence.ids(e), ['2026-12-01T09:00:00', '2026-12-10T09:00:00']);
  assert.equal(Recurrence.isRecurring({ id: 'x', start: '2026-12-01T09:00:00' }), false);
  assert.equal(Recurrence.isUnbounded(e), false);
  assert.equal(Recurrence.isUnbounded(event('2026-12-01T09:00:00', { frequency: 'daily' })), true);
  assert.equal(Recurrence.isUnbounded(event('2026-12-01T09:00:00', { frequency: 'daily', count: 2 })), false);
});

test('Occurrence: ids are made and told apart; an occurrence is the event as that time', () => {
  assert.equal(Occurrence.idOf('swim', '2026-12-21T18:00:00'), 'swim#2026-12-21T18:00:00');
  assert.deepEqual(Occurrence.split('swim#2026-12-21T18:00:00'), { eventId: 'swim', recurrenceId: '2026-12-21T18:00:00' });
  for (const id of ['swim', 'swim#', '#2026-12-21T18:00:00', 'swim#tomorrow', null]) assert.equal(Occurrence.split(id), null, String(id));

  const swim = event('2026-11-30T18:00:00', { frequency: 'weekly', count: 5 }, {
    id: 'swim', uid: 'swim@example.org', title: 'Swimming',
    recurrenceOverrides: { '2026-12-14T18:00:00': { excluded: true }, '2026-12-21T18:00:00': { start: '2026-12-21T19:00:00', title: 'Late swim' } }
  });
  const plain = Occurrence.of(swim, '2026-12-07T18:00:00');
  assert.deepEqual(plain, { id: 'swim#2026-12-07T18:00:00', uid: 'swim@example.org', baseEventId: 'swim', title: 'Swimming', start: '2026-12-07T18:00:00', timeZone: 'Europe/Madrid', duration: 'PT1H', recurrenceId: '2026-12-07T18:00:00', recurrenceIdTimeZone: 'Europe/Madrid' });
  const moved = Occurrence.of(swim, '2026-12-21T18:00:00');
  assert.equal(moved.start, '2026-12-21T19:00:00');
  assert.equal(moved.title, 'Late swim');
  assert.equal(moved.recurrenceId, '2026-12-21T18:00:00');
  assert.equal('recurrenceRules' in moved || 'recurrenceOverrides' in moved, false);
  assert.equal(Occurrence.of(swim, '2026-12-14T18:00:00'), null, 'excluded');
  assert.equal(Occurrence.of(swim, '2026-12-08T18:00:00'), null, 'not given by the rules');
  assert.equal(Occurrence.of(swim, '2027-01-04T18:00:00'), null, 'after the count');
  assert.equal(Occurrence.of({ id: 'x', start: '2026-12-01T09:00:00' }, '2026-12-01T09:00:00'), null, 'not recurring');
  // an event with no zone has no recurrenceIdTimeZone
  assert.equal('recurrenceIdTimeZone' in Occurrence.of({ ...swim, timeZone: null }, '2026-12-07T18:00:00'), false);
});
