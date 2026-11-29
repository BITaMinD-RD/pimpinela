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
  for (const rule of [{ frequency: 'hourly' }, { frequency: 'secondly', byHour: [9], bySecond: [0, 60] }, { frequency: 'monthly', byDay: [{ day: 'mo' }], bySetPosition: [-1] },
    { frequency: 'yearly', byYearDay: [100, -1], byWeekNo: [20, -1], byDay: [{ day: 'mo' }] }, { frequency: 'yearly', byDay: [{ day: 'mo', nthOfPeriod: 20 }] }, { frequency: 'weekly', byMonthDay: [1], firstDayOfWeek: 'su' }]) {
    assert.equal(Recurrence.check(rule), null, JSON.stringify(rule));
  }
  const refused = {
    'frequency "fortnightly" is not supported (yearly, monthly, weekly, daily, hourly, minutely, secondly are)': { frequency: 'fortnightly' },
    'byEaster is not supported in a monthly rule': { frequency: 'monthly', byEaster: [0] },
    'bySetPosition must be a list of positions, 1 to 366 or -1 to -366': { frequency: 'monthly', bySetPosition: [0] },
    'byHour must be a list of hours, 0 to 23': { frequency: 'daily', byHour: [24] },
    'byMinute must be a list of minutes, 0 to 59': { frequency: 'daily', byMinute: [] },
    'bySecond must be a list of seconds, 0 to 60': { frequency: 'daily', bySecond: [61] },
    'byYearDay must be a list of days, 1 to 366 or -1 to -366': { frequency: 'yearly', byYearDay: [367] },
    'byWeekNo must be a list of weeks, 1 to 53 or -1 to -53': { frequency: 'yearly', byWeekNo: [0] },
    'byMonthDay must be a list of days, 1 to 31 or -1 to -31': { frequency: 'weekly', byMonthDay: [32] },
    'count and until cannot both be there': { frequency: 'daily', count: 2, until: '2027-01-01T00:00:00' },
    'rscale "hebrew" is not supported (gregorian is)': { frequency: 'daily', rscale: 'hebrew' },
    'skip "forward" is not supported (omit is)': { frequency: 'monthly', skip: 'forward' },
    'nthOfPeriod is not supported in a weekly rule': { frequency: 'weekly', byDay: [{ day: 'mo', nthOfPeriod: 1 }] },
    'nthOfPeriod is not supported in a hourly rule': { frequency: 'hourly', byDay: [{ day: 'mo', nthOfPeriod: 1 }] },
    'nthOfPeriod is not supported with byWeekNo': { frequency: 'yearly', byWeekNo: [1], byDay: [{ day: 'mo', nthOfPeriod: 1 }] },
    'nthOfPeriod must be a whole number, 1 to 5 or -1 to -5': { frequency: 'monthly', byDay: [{ day: 'mo', nthOfPeriod: 6 }] },
    'nthOfPeriod must be a whole number, 1 to 53 or -1 to -53': { frequency: 'yearly', byDay: [{ day: 'mo', nthOfPeriod: 54 }] },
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
  assert.throws(() => Recurrence.ids(event('2026-01-01T09:00:00', { frequency: 'daily', rscale: 'hebrew' })), error => error.type === 'unsupportedFilter' && /hebrew/.test(error.message));
  assert.throws(() => Recurrence.ids(event('2026-01-01T09:00:00', { frequency: 'secondly' })), { type: 'tooManyOccurrences' });
  assert.throws(() => Recurrence.ids(event('2026-01-01T09:00:00', { frequency: 'yearly' })), { type: 'tooManyOccurrences' }, 'no end before the year 9999');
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

// ------------------------------------------------------------------------------------------------------------------------------------------------------ RFC 5545 3.8.5.3

/** The text of an RRULE as the object of a RecurrenceRule, with UNTIL as the wall time it says (the examples of the RFC give it in UTC, and every end here is a day or so after the last time) */
const rrule = text => {
  const rule = {};
  const list = value => value.split(',').map(Number);
  for (const [name, value] of text.split(';').map(part => part.split('='))) {
    if (name === 'FREQ') rule.frequency = value.toLowerCase();
    else if (name === 'INTERVAL' || name === 'COUNT') rule[name.toLowerCase()] = Number(value);
    else if (name === 'UNTIL') rule.until = LocalDateTime.format(LocalDateTime.parse(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T${(value.slice(9, 15) || '000000').replace(/(..)(..)(..)/, '$1:$2:$3')}`));
    else if (name === 'BYMONTH') rule.byMonth = value.split(',');
    else if (name === 'BYDAY') rule.byDay = value.split(',').map(day => ({ day: day.slice(-2).toLowerCase(), ...(day.length > 2 && { nthOfPeriod: Number(day.slice(0, -2)) }) }));
    else if (name === 'WKST') rule.firstDayOfWeek = value.toLowerCase();
    else rule[{ BYMONTHDAY: 'byMonthDay', BYYEARDAY: 'byYearDay', BYWEEKNO: 'byWeekNo', BYHOUR: 'byHour', BYMINUTE: 'byMinute', BYSECOND: 'bySecond', BYSETPOS: 'bySetPosition' }[name]] = list(value);
  }
  return rule;
};
/** The times of `DTSTART` with `RRULE`, as `1997-09-02T09:00:00`, in a window written as texts */
const times = (start, text, { from, to } = {}, more = {}) => Recurrence.ids({ id: 'e', start, timeZone: 'America/New_York', recurrenceRules: [rrule(text)], ...more }, { from: from && wall(from), to: to && wall(to) });
/** The dates of the same (the hour is the one of the start) */
const dates = (start, text, window) => times(start, text, window).map(day);

test('RFC 5545 3.8.5.3: daily, with a count, an end, an interval and a month', () => {
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=DAILY;COUNT=10'), ['1997-09-02', '1997-09-03', '1997-09-04', '1997-09-05', '1997-09-06', '1997-09-07', '1997-09-08', '1997-09-09', '1997-09-10', '1997-09-11']);
  const until = dates('1997-09-02T09:00:00', 'FREQ=DAILY;UNTIL=19971224T000000Z');
  assert.deepEqual([until.length, until[0], until.at(-1)], [113, '1997-09-02', '1997-12-23']);
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=DAILY;INTERVAL=2', { to: '1997-09-12T23:59:59' }), ['1997-09-02', '1997-09-04', '1997-09-06', '1997-09-08', '1997-09-10', '1997-09-12']);
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=DAILY;INTERVAL=10;COUNT=5'), ['1997-09-02', '1997-09-12', '1997-09-22', '1997-10-02', '1997-10-12']);
  // every day in January for three years, said as daily with a month and as yearly with a month and all the days of the week
  const january = dates('1998-01-01T09:00:00', 'FREQ=YEARLY;UNTIL=20000131T140000Z;BYMONTH=1;BYDAY=SU,MO,TU,WE,TH,FR,SA');
  assert.equal(january.length, 93);
  assert.deepEqual(dates('1998-01-01T09:00:00', 'FREQ=DAILY;UNTIL=20000131T140000Z;BYMONTH=1'), january);
  assert.deepEqual([january[0], january[30], january[31], january.at(-1)], ['1998-01-01', '1998-01-31', '1999-01-01', '2000-01-31']);
});

test('RFC 5545 3.8.5.3: weekly, with days of the week and a week start', () => {
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=WEEKLY;COUNT=10'), ['1997-09-02', '1997-09-09', '1997-09-16', '1997-09-23', '1997-09-30', '1997-10-07', '1997-10-14', '1997-10-21', '1997-10-28', '1997-11-04']);
  const until = dates('1997-09-02T09:00:00', 'FREQ=WEEKLY;UNTIL=19971224T000000Z');
  assert.deepEqual([until.length, until.at(-1)], [17, '1997-12-23']);
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=WEEKLY;INTERVAL=2;WKST=SU', { to: '1998-01-31T00:00:00' }),
    ['1997-09-02', '1997-09-16', '1997-09-30', '1997-10-14', '1997-10-28', '1997-11-11', '1997-11-25', '1997-12-09', '1997-12-23', '1998-01-06', '1998-01-20']);
  const tuesdays = ['1997-09-02', '1997-09-04', '1997-09-09', '1997-09-11', '1997-09-16', '1997-09-18', '1997-09-23', '1997-09-25', '1997-09-30', '1997-10-02'];
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=WEEKLY;UNTIL=19971007T000000Z;WKST=SU;BYDAY=TU,TH'), tuesdays);
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=WEEKLY;COUNT=10;WKST=SU;BYDAY=TU,TH'), tuesdays);
  assert.deepEqual(dates('1997-09-01T09:00:00', 'FREQ=WEEKLY;INTERVAL=2;UNTIL=19971224T000000Z;WKST=SU;BYDAY=MO,WE,FR'), ['1997-09-01', '1997-09-03', '1997-09-05', '1997-09-15', '1997-09-17', '1997-09-19', '1997-09-29',
    '1997-10-01', '1997-10-03', '1997-10-13', '1997-10-15', '1997-10-17', '1997-10-27', '1997-10-29', '1997-10-31', '1997-11-10', '1997-11-12', '1997-11-14', '1997-11-24', '1997-11-26', '1997-11-28',
    '1997-12-08', '1997-12-10', '1997-12-12', '1997-12-22']);
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=WEEKLY;INTERVAL=2;COUNT=8;WKST=SU;BYDAY=TU,TH'), ['1997-09-02', '1997-09-04', '1997-09-16', '1997-09-18', '1997-09-30', '1997-10-02', '1997-10-14', '1997-10-16']);
  // the week start changes which days are in the same week
  assert.deepEqual(dates('1997-08-05T09:00:00', 'FREQ=WEEKLY;INTERVAL=2;COUNT=4;WKST=MO;BYDAY=TU,SU'), ['1997-08-05', '1997-08-10', '1997-08-19', '1997-08-24']);
  assert.deepEqual(dates('1997-08-05T09:00:00', 'FREQ=WEEKLY;INTERVAL=2;COUNT=4;WKST=SU;BYDAY=TU,SU'), ['1997-08-05', '1997-08-17', '1997-08-19', '1997-08-31']);
});

test('RFC 5545 3.8.5.3: monthly', () => {
  assert.deepEqual(dates('1997-09-05T09:00:00', 'FREQ=MONTHLY;COUNT=10;BYDAY=1FR'), ['1997-09-05', '1997-10-03', '1997-11-07', '1997-12-05', '1998-01-02', '1998-02-06', '1998-03-06', '1998-04-03', '1998-05-01', '1998-06-05']);
  assert.deepEqual(dates('1997-09-05T09:00:00', 'FREQ=MONTHLY;UNTIL=19971224T000000Z;BYDAY=1FR'), ['1997-09-05', '1997-10-03', '1997-11-07', '1997-12-05']);
  assert.deepEqual(dates('1997-09-07T09:00:00', 'FREQ=MONTHLY;INTERVAL=2;COUNT=10;BYDAY=1SU,-1SU'),
    ['1997-09-07', '1997-09-28', '1997-11-02', '1997-11-30', '1998-01-04', '1998-01-25', '1998-03-01', '1998-03-29', '1998-05-03', '1998-05-31']);
  assert.deepEqual(dates('1997-09-22T09:00:00', 'FREQ=MONTHLY;COUNT=6;BYDAY=-2MO'), ['1997-09-22', '1997-10-20', '1997-11-17', '1997-12-22', '1998-01-19', '1998-02-16']);
  assert.deepEqual(dates('1997-09-28T09:00:00', 'FREQ=MONTHLY;BYMONTHDAY=-3', { to: '1998-06-30T23:59:59' }),
    ['1997-09-28', '1997-10-29', '1997-11-28', '1997-12-29', '1998-01-29', '1998-02-26', '1998-03-29', '1998-04-28', '1998-05-29', '1998-06-28']);
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=MONTHLY;COUNT=10;BYMONTHDAY=2,15'), ['1997-09-02', '1997-09-15', '1997-10-02', '1997-10-15', '1997-11-02', '1997-11-15', '1997-12-02', '1997-12-15', '1998-01-02', '1998-01-15']);
  assert.deepEqual(dates('1997-09-30T09:00:00', 'FREQ=MONTHLY;COUNT=10;BYMONTHDAY=1,-1'), ['1997-09-30', '1997-10-01', '1997-10-31', '1997-11-01', '1997-11-30', '1997-12-01', '1997-12-31', '1998-01-01', '1998-01-31', '1998-02-01']);
  assert.deepEqual(dates('1997-09-10T09:00:00', 'FREQ=MONTHLY;INTERVAL=18;COUNT=10;BYMONTHDAY=10,11,12,13,14,15'),
    ['1997-09-10', '1997-09-11', '1997-09-12', '1997-09-13', '1997-09-14', '1997-09-15', '1999-03-10', '1999-03-11', '1999-03-12', '1999-03-13']);
  assert.deepEqual(dates('1997-09-02T09:00:00', 'FREQ=MONTHLY;INTERVAL=2;BYDAY=TU', { to: '1998-03-31T23:59:59' }),
    ['1997-09-02', '1997-09-09', '1997-09-16', '1997-09-23', '1997-09-30', '1997-11-04', '1997-11-11', '1997-11-18', '1997-11-25', '1998-01-06', '1998-01-13', '1998-01-20', '1998-01-27',
      '1998-03-03', '1998-03-10', '1998-03-17', '1998-03-24', '1998-03-31']);
  // the 31st that some months do not have, and the 30th that February does not
  assert.deepEqual(dates('2007-01-15T09:00:00', 'FREQ=MONTHLY;BYMONTHDAY=15,30;COUNT=5'), ['2007-01-15', '2007-01-30', '2007-02-15', '2007-03-15', '2007-03-30']);
  // the Friday the 13th, which the start (a Tuesday) is not, so that it is only the first time; excluded as the RFC does with an EXDATE
  const unlucky = { recurrenceOverrides: { '1997-09-02T09:00:00': { excluded: true } } };
  assert.deepEqual(times('1997-09-02T09:00:00', 'FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13', { to: '2000-12-31T00:00:00' }, unlucky).map(day), ['1998-02-13', '1998-03-13', '1998-11-13', '1999-08-13', '2000-10-13']);
  assert.deepEqual(dates('1997-09-13T09:00:00', 'FREQ=MONTHLY;BYDAY=SA;BYMONTHDAY=7,8,9,10,11,12,13;COUNT=10'),
    ['1997-09-13', '1997-10-11', '1997-11-08', '1997-12-13', '1998-01-10', '1998-02-07', '1998-03-07', '1998-04-11', '1998-05-09', '1998-06-13']);
});

test('RFC 5545 3.8.5.3: yearly', () => {
  assert.deepEqual(dates('1997-06-10T09:00:00', 'FREQ=YEARLY;COUNT=10;BYMONTH=6,7'), ['1997-06-10', '1997-07-10', '1998-06-10', '1998-07-10', '1999-06-10', '1999-07-10', '2000-06-10', '2000-07-10', '2001-06-10', '2001-07-10']);
  assert.deepEqual(dates('1997-03-10T09:00:00', 'FREQ=YEARLY;INTERVAL=2;COUNT=10;BYMONTH=1,2,3'),
    ['1997-03-10', '1999-01-10', '1999-02-10', '1999-03-10', '2001-01-10', '2001-02-10', '2001-03-10', '2003-01-10', '2003-02-10', '2003-03-10']);
  assert.deepEqual(dates('1997-01-01T09:00:00', 'FREQ=YEARLY;INTERVAL=3;COUNT=10;BYYEARDAY=1,100,200'),
    ['1997-01-01', '1997-04-10', '1997-07-19', '2000-01-01', '2000-04-09', '2000-07-18', '2003-01-01', '2003-04-10', '2003-07-19', '2006-01-01']);
  assert.deepEqual(dates('1997-05-19T09:00:00', 'FREQ=YEARLY;BYDAY=20MO', { to: '1999-12-31T00:00:00' }), ['1997-05-19', '1998-05-18', '1999-05-17']);
  assert.deepEqual(dates('1997-05-12T09:00:00', 'FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO', { to: '1999-12-31T00:00:00' }), ['1997-05-12', '1998-05-11', '1999-05-17']);
  assert.deepEqual(dates('1997-03-13T09:00:00', 'FREQ=YEARLY;BYMONTH=3;BYDAY=TH', { to: '1999-03-31T23:59:59' }),
    ['1997-03-13', '1997-03-20', '1997-03-27', '1998-03-05', '1998-03-12', '1998-03-19', '1998-03-26', '1999-03-04', '1999-03-11', '1999-03-18', '1999-03-25']);
  assert.deepEqual(dates('1997-06-05T09:00:00', 'FREQ=YEARLY;BYDAY=TH;BYMONTH=6,7,8', { to: '1998-07-05T00:00:00' }), ['1997-06-05', '1997-06-12', '1997-06-19', '1997-06-26', '1997-07-03', '1997-07-10', '1997-07-17',
    '1997-07-24', '1997-07-31', '1997-08-07', '1997-08-14', '1997-08-21', '1997-08-28', '1998-06-04', '1998-06-11', '1998-06-18', '1998-06-25', '1998-07-02']);
  // the Tuesday after the first Monday of November
  assert.deepEqual(dates('1996-11-05T09:00:00', 'FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8', { to: '2004-12-31T00:00:00' }), ['1996-11-05', '2000-11-07', '2004-11-02']);
});

test('RFC 5545 3.8.5.3: BYSETPOS picks from the set that each period gives', () => {
  // the third of the Tuesdays, Wednesdays and Thursdays of the month
  assert.deepEqual(dates('1997-09-04T09:00:00', 'FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3'), ['1997-09-04', '1997-10-07', '1997-11-06']);
  // the second to last weekday of the month
  assert.deepEqual(dates('1997-09-29T09:00:00', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-2', { to: '1998-03-31T23:59:59' }), ['1997-09-29', '1997-10-30', '1997-11-27', '1997-12-30', '1998-01-29', '1998-02-26', '1998-03-30']);
  // the positions are of the whole set of the period, also what comes before the start; and a position that is not there gives nothing
  assert.deepEqual(dates('2026-12-15T09:00:00', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1,-1;COUNT=4'), ['2026-12-15', '2026-12-31', '2027-01-01', '2027-01-29']);
  assert.deepEqual(dates('2026-12-01T09:00:00', 'FREQ=MONTHLY;BYDAY=MO;BYSETPOS=5;COUNT=3'), ['2026-12-01', '2027-03-29', '2027-05-31'], 'December 2026 has no fifth Monday, nor have the months after it until March: the start is the only one of December');
  // the last working day of the year; a week's last day with a week that starts on Sunday
  assert.deepEqual(dates('2026-12-31T09:00:00', 'FREQ=YEARLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3'), ['2026-12-31', '2027-12-31', '2028-12-29']);
  assert.deepEqual(dates('2026-12-02T09:00:00', 'FREQ=WEEKLY;BYDAY=MO,WE,FR;BYSETPOS=-1;WKST=SU;COUNT=3'), ['2026-12-02', '2026-12-04', '2026-12-11']);
});

test('RFC 5545 3.8.5.3: hourly, minutely and secondly, and the parts that make a day have more times', () => {
  const at = (start, text, window) => times(start, text, window).map(wall => wall.slice(0, 16).replace('T', ' '));
  assert.deepEqual(at('1997-09-02T09:00:00', 'FREQ=HOURLY;INTERVAL=3;UNTIL=19970902T170000'), ['1997-09-02 09:00', '1997-09-02 12:00', '1997-09-02 15:00']);
  assert.deepEqual(at('1997-09-02T09:00:00', 'FREQ=MINUTELY;INTERVAL=15;COUNT=6'), ['1997-09-02 09:00', '1997-09-02 09:15', '1997-09-02 09:30', '1997-09-02 09:45', '1997-09-02 10:00', '1997-09-02 10:15']);
  assert.deepEqual(at('1997-09-02T09:00:00', 'FREQ=MINUTELY;INTERVAL=90;COUNT=4'), ['1997-09-02 09:00', '1997-09-02 10:30', '1997-09-02 12:00', '1997-09-02 13:30']);
  const every20 = [];
  for (const d of ['1997-09-02', '1997-09-03']) for (let h = 9; h <= 16; h++) for (const m of ['00', '20', '40']) every20.push(`${d} ${String(h).padStart(2, '0')}:${m}`);
  assert.deepEqual(at('1997-09-02T09:00:00', 'FREQ=DAILY;BYHOUR=9,10,11,12,13,14,15,16;BYMINUTE=0,20,40', { to: '1997-09-03T23:59:59' }), every20);
  assert.deepEqual(at('1997-09-02T09:00:00', 'FREQ=MINUTELY;INTERVAL=20;BYHOUR=9,10,11,12,13,14,15,16', { to: '1997-09-03T23:59:59' }), every20);
  // the parts that are not there come from the start, down to the second
  assert.deepEqual(times('2026-12-01T09:15:30', 'FREQ=DAILY;BYHOUR=9,17;COUNT=4'), ['2026-12-01T09:15:30', '2026-12-01T17:15:30', '2026-12-02T09:15:30', '2026-12-02T17:15:30']);
  assert.deepEqual(times('2026-12-01T09:15:30', 'FREQ=HOURLY;BYMINUTE=0,45;COUNT=4'), ['2026-12-01T09:15:30', '2026-12-01T09:45:30', '2026-12-01T10:00:30', '2026-12-01T10:45:30']);
  assert.deepEqual(times('2026-12-01T09:00:00', 'FREQ=MINUTELY;BYSECOND=0,30,60;COUNT=5'), ['2026-12-01T09:00:00', '2026-12-01T09:00:30', '2026-12-01T09:01:00', '2026-12-01T09:01:30', '2026-12-01T09:02:00']);
  assert.deepEqual(times('2026-12-31T23:59:58', 'FREQ=SECONDLY;INTERVAL=2;COUNT=3'), ['2026-12-31T23:59:58', '2027-01-01T00:00:00', '2027-01-01T00:00:02']);
  assert.deepEqual(times('2026-12-31T22:30:00', 'FREQ=HOURLY;INTERVAL=25;COUNT=3'), ['2026-12-31T22:30:00', '2027-01-01T23:30:00', '2027-01-03T00:30:00']);
  // the limits of a short frequency: days of the week, the minute of an hour, the second
  assert.deepEqual(times('2026-12-04T23:00:00', 'FREQ=HOURLY;INTERVAL=2;BYDAY=MO;COUNT=4'), ['2026-12-04T23:00:00', '2026-12-07T01:00:00', '2026-12-07T03:00:00', '2026-12-07T05:00:00']);
  assert.deepEqual(times('2026-12-01T09:00:00', 'FREQ=SECONDLY;BYMINUTE=2;BYSECOND=5,6;COUNT=4'), ['2026-12-01T09:00:00', '2026-12-01T09:02:05', '2026-12-01T09:02:06', '2026-12-01T10:02:05']);
  // a rare limit does not need a step for each of the seconds that it lets out
  assert.deepEqual(times('2026-12-01T09:00:00', 'FREQ=SECONDLY;BYMONTH=3;BYMONTHDAY=1;BYHOUR=2;BYMINUTE=3;BYSECOND=4;COUNT=2'), ['2026-12-01T09:00:00', '2027-03-01T02:03:04']);
  // fractions of a second of the start stay
  assert.deepEqual(times('2026-12-01T09:00:00.5', 'FREQ=MINUTELY;COUNT=2'), ['2026-12-01T09:00:00.5', '2026-12-01T09:01:00.5']);
});

test('RFC 5545: the weeks of the year, which may start in the year before; a day that a month does not have is skipped', () => {
  // 2026 has 53 weeks; its first one starts on the 29th of December 2025
  assert.deepEqual(dates('2025-12-29T09:00:00', 'FREQ=YEARLY;BYWEEKNO=1;BYDAY=MO;COUNT=3'), ['2025-12-29', '2027-01-04', '2028-01-03']);
  assert.deepEqual(dates('2020-12-28T09:00:00', 'FREQ=YEARLY;BYWEEKNO=53;BYDAY=MO;COUNT=3'), ['2020-12-28', '2026-12-28', '2032-12-27']);
  assert.deepEqual(dates('2020-12-28T09:00:00', 'FREQ=YEARLY;BYWEEKNO=-1;BYDAY=MO;COUNT=4'), ['2020-12-28', '2021-12-27', '2022-12-26', '2023-12-25']);
  // the week number alone gives the weekday of the start; the week start decides what is the first week
  assert.deepEqual(dates('2027-01-03T09:00:00', 'FREQ=YEARLY;BYWEEKNO=1;COUNT=3;WKST=SU'), ['2027-01-03', '2028-01-02', '2028-12-31'], 'the first week of 2029 starts on a Sunday, the 31st of December 2028');
  assert.deepEqual(dates('2027-01-03T09:00:00', 'FREQ=YEARLY;BYWEEKNO=1;COUNT=3'), ['2027-01-03', '2027-01-10', '2028-01-09']);
  assert.deepEqual(dates('2026-02-28T09:00:00', 'FREQ=MONTHLY;BYMONTHDAY=29,30,31;COUNT=5'), ['2026-02-28', '2026-03-29', '2026-03-30', '2026-03-31', '2026-04-29']);
  assert.deepEqual(dates('2026-12-31T09:00:00', 'FREQ=YEARLY;BYYEARDAY=-1,1;COUNT=4'), ['2026-12-31', '2027-01-01', '2027-12-31', '2028-01-01']);
  assert.deepEqual(dates('2024-01-01T09:00:00', 'FREQ=YEARLY;BYYEARDAY=366;COUNT=2'), ['2024-01-01', '2024-12-31'], 'the 366th day is only in leap years: the next is 2028');
  assert.deepEqual(dates('2026-12-01T09:00:00', 'FREQ=YEARLY;BYDAY=-1SU;COUNT=3'), ['2026-12-01', '2026-12-27', '2027-12-26']);
  // parts that RFC 5545 only allows in a yearly rule limit in the others
  assert.deepEqual(dates('2026-12-01T09:00:00', 'FREQ=DAILY;BYWEEKNO=50,51;BYDAY=MO;COUNT=3'), ['2026-12-01', '2026-12-14', '2026-12-07'].sort());
});

test('ids: a window gives what the whole rule gives inside it, whatever the frequency, for rules with a count too', () => {
  const rules = [
    ['2026-01-31T09:00:00', 'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=31,-1'], ['2026-03-04T09:30:00', 'FREQ=YEARLY;INTERVAL=3;BYMONTH=2,3;BYDAY=1MO,-1FR', 2045], ['2026-03-04T09:30:00', 'FREQ=YEARLY;BYWEEKNO=9,-2;BYDAY=TH,SU;WKST=SU', 2040],
    ['2026-03-04T09:30:00', 'FREQ=WEEKLY;INTERVAL=3;BYDAY=SU,TU;WKST=SU'], ['2026-03-04T09:30:00', 'FREQ=DAILY;INTERVAL=5;BYHOUR=0,9,23'], ['2026-03-04T09:30:00', 'FREQ=HOURLY;INTERVAL=7;BYDAY=MO,SA'],
    ['2026-03-04T09:30:15', 'FREQ=MINUTELY;INTERVAL=11;BYHOUR=3,4'], ['2026-03-04T09:30:15', 'FREQ=SECONDLY;INTERVAL=1000;BYMINUTE=5,6'], ['2026-03-04T09:30:15', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1,2']
  ];
  for (const [start, text, year = 2027] of rules) {
    const end = `UNTIL=${year}1231T000000Z`;
    const whole = times(start, `${text};${end}`);
    assert.ok(whole.length > 3, text);
    const from = whole[Math.floor(whole.length / 3)];
    const to = whole[Math.floor((2 * whole.length) / 3)];
    const inside = times(start, `${text};${end}`, { from, to });
    assert.deepEqual(inside, whole.filter(time => time >= from && time <= to), text);
    // with no end of its own, and a window far from the start
    const far = times(start, text, { from: '2038-01-01T00:00:00', to: '2039-12-31T00:00:00' });
    assert.ok(far.length > 0 && far.every(time => time >= '2038-01-01' && time <= '2039-12-31T00:00:00'), text);
    // with a count, the times before the window still count
    const counted = times(start, `${text};COUNT=${whole.length}`);
    assert.deepEqual(counted, whole.slice(0, counted.length));
    assert.deepEqual(times(start, `${text};COUNT=${whole.length}`, { from, to }), counted.filter(time => time >= from && time <= to), text);
  }
});

test('ids: the guard counts the periods of a sub-daily rule too, and a rule that can never match ends', () => {
  const e = event('2026-12-01T09:00:00', { frequency: 'secondly' });
  assert.throws(() => Recurrence.ids(e, { to: wall('2027-12-01T00:00:00') }), { type: 'tooManyOccurrences' });
  assert.equal(Recurrence.ids(e, { to: wall('2026-12-01T09:00:10') }).length, 11);
  assert.throws(() => Recurrence.ids(e, { to: wall('2026-12-01T09:00:10'), steps: 5 }), { type: 'tooManyOccurrences' });
  // February has no 30th: only the start, and the rule is gone through to the end of the window and no further
  assert.deepEqual(Recurrence.ids(event('2026-12-01T09:00:00', { frequency: 'yearly', byMonth: ['2'], byMonthDay: [30] }), { to: wall('2030-01-01T00:00:00') }), ['2026-12-01T09:00:00']);
  assert.throws(() => Recurrence.ids(event('2026-12-01T09:00:00', { frequency: 'yearly', byMonth: ['2'], byMonthDay: [30], count: 2 })), { type: 'tooManyOccurrences' });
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
