import test from 'node:test';
import assert from 'node:assert/strict';
import { RRule } from '../RRule.js';

const zoned = { zone: 'Europe/Madrid', allDay: false };
const rule = (text, context = zoned) => RRule.parse(text, context);

test('format and parse: every part the package understands goes out as iCalendar writes it and comes back the same', () => {
  const cases = [
    [{ '@type': 'RecurrenceRule', frequency: 'daily' }, 'FREQ=DAILY'],
    [{ '@type': 'RecurrenceRule', frequency: 'weekly', interval: 2, count: 10, byDay: [{ '@type': 'NDay', day: 'mo' }, { '@type': 'NDay', day: 'we' }], firstDayOfWeek: 'su' }, 'FREQ=WEEKLY;INTERVAL=2;COUNT=10;BYDAY=MO,WE;WKST=SU'],
    [{ '@type': 'RecurrenceRule', frequency: 'monthly', byDay: [{ '@type': 'NDay', day: 'tu', nthOfPeriod: 2 }, { '@type': 'NDay', day: 'fr', nthOfPeriod: -1 }] }, 'FREQ=MONTHLY;BYDAY=2TU,-1FR'],
    [{ '@type': 'RecurrenceRule', frequency: 'monthly', byMonthDay: [1, -1] }, 'FREQ=MONTHLY;BYMONTHDAY=1,-1'],
    [{ '@type': 'RecurrenceRule', frequency: 'yearly', byMonth: ['12', '2'], byMonthDay: [24] }, 'FREQ=YEARLY;BYMONTH=12,2;BYMONTHDAY=24'],
    [{ '@type': 'RecurrenceRule', frequency: 'yearly', interval: 1 }, 'FREQ=YEARLY;INTERVAL=1'],
    [{ '@type': 'RecurrenceRule', frequency: 'monthly', byDay: [{ '@type': 'NDay', day: 'mo' }, { '@type': 'NDay', day: 'fr' }], bySetPosition: [-2] }, 'FREQ=MONTHLY;BYDAY=MO,FR;BYSETPOS=-2'],
    [{ '@type': 'RecurrenceRule', frequency: 'yearly', interval: 3, count: 10, byYearDay: [1, 100, -1] }, 'FREQ=YEARLY;INTERVAL=3;COUNT=10;BYYEARDAY=1,100,-1'],
    [{ '@type': 'RecurrenceRule', frequency: 'yearly', byWeekNo: [20, -1], byDay: [{ '@type': 'NDay', day: 'mo' }], firstDayOfWeek: 'su' }, 'FREQ=YEARLY;BYWEEKNO=20,-1;BYDAY=MO;WKST=SU'],
    [{ '@type': 'RecurrenceRule', frequency: 'daily', byHour: [9, 17], byMinute: [0, 30], bySecond: [15] }, 'FREQ=DAILY;BYHOUR=9,17;BYMINUTE=0,30;BYSECOND=15'],
    [{ '@type': 'RecurrenceRule', frequency: 'hourly', interval: 3, until: '2026-12-02T17:00:00' }, 'FREQ=HOURLY;INTERVAL=3;UNTIL=20261202T160000Z'],
    [{ '@type': 'RecurrenceRule', frequency: 'minutely', interval: 15, count: 6 }, 'FREQ=MINUTELY;INTERVAL=15;COUNT=6'],
    [{ '@type': 'RecurrenceRule', frequency: 'secondly', byMonth: ['3'], byMonthDay: [1] }, 'FREQ=SECONDLY;BYMONTH=3;BYMONTHDAY=1']
  ];
  for (const [object, text] of cases) {
    assert.equal(RRule.format(object, zoned), text);
    assert.deepEqual(rule(text), object, text);
  }
});

test('UNTIL: a date for an all-day event, UTC for one with a zone or in UTC, floating for a zoneless one, and back into the zone of the event', () => {
  const until = '2027-03-31T23:30:00';
  const base = { '@type': 'RecurrenceRule', frequency: 'daily' };
  assert.equal(RRule.format({ ...base, until }, zoned), 'FREQ=DAILY;UNTIL=20270331T213000Z', 'Madrid is on summer time by the 31st of March');
  assert.deepEqual(rule('FREQ=DAILY;UNTIL=20270331T213000Z'), { ...base, until });
  assert.equal(RRule.format({ ...base, until }, { zone: 'Etc/UTC', allDay: false }), 'FREQ=DAILY;UNTIL=20270331T233000Z');
  assert.equal(RRule.format({ ...base, until }, { zone: null, allDay: false }), 'FREQ=DAILY;UNTIL=20270331T233000');
  assert.deepEqual(rule('FREQ=DAILY;UNTIL=20270331T233000', { zone: null, allDay: false }), { ...base, until });
  assert.equal(RRule.format({ ...base, until: '2027-03-31T00:00:00' }, { zone: null, allDay: true }), 'FREQ=DAILY;UNTIL=20270331');
  assert.deepEqual(rule('FREQ=DAILY;UNTIL=20270331', { zone: null, allDay: true }), { ...base, until: '2027-03-31T00:00:00' });
  assert.equal(rule('FREQ=DAILY;UNTIL=20270331', { zone: null, allDay: false }).until, '2027-03-31T23:59:59', 'a date ends a rule of times at the end of that day');
});

test('parse: lower case, a week start outside a weekly rule and RSCALE=GREGORIAN are read; what the package does not understand is nothing', () => {
  assert.deepEqual(rule('freq=weekly;byday=mo'), { '@type': 'RecurrenceRule', frequency: 'weekly', byDay: [{ '@type': 'NDay', day: 'mo' }] });
  assert.equal(rule('FREQ=DAILY;WKST=MO').firstDayOfWeek, undefined);
  assert.equal(rule('RSCALE=GREGORIAN;FREQ=DAILY').frequency, 'daily');
  assert.equal(rule('FREQ=YEARLY;BYWEEKNO=20;WKST=SU').firstDayOfWeek, 'su', 'a week start is kept where it says which week is the first');
  assert.deepEqual(rule('FREQ=MONTHLY;BYSETPOS=-1;BYDAY=MO,TU,WE,TH,FR').bySetPosition, [-1]);
  for (const text of ['FREQ=MONTHLY;BYSETPOS=0;BYDAY=MO', 'FREQ=YEARLY;BYWEEKNO=54', 'FREQ=DAILY;BYHOUR=24', 'FREQ=DAILY;BYMINUTE=x', 'FREQ=YEARLY;BYYEARDAY=0', 'FREQ=FORTNIGHTLY', 'FREQ=DAILY;BYEASTER=1',
    'FREQ=DAILY;COUNT=3;UNTIL=20270101', 'FREQ=DAILY;INTERVAL=0', 'FREQ=YEARLY;BYMONTH=6L', 'FREQ=DAILY;RSCALE=HEBREW', 'FREQ=DAILY;SKIP=FORWARD', 'FREQ=WEEKLY;BYDAY=XX', 'COUNT=3', 'FREQ=DAILY;FREQ=DAILY', 'nonsense', 'FREQ=DAILY;UNTIL=soon', 'FREQ=WEEKLY;BYDAY=2MO']) {
    assert.equal(rule(text), null, text);
  }
});
