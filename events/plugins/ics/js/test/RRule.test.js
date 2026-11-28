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
    [{ '@type': 'RecurrenceRule', frequency: 'yearly', interval: 1 }, 'FREQ=YEARLY;INTERVAL=1']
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
  for (const text of ['FREQ=HOURLY', 'FREQ=MONTHLY;BYSETPOS=-1;BYDAY=MO,TU', 'FREQ=YEARLY;BYWEEKNO=20', 'FREQ=DAILY;BYHOUR=9', 'FREQ=DAILY;COUNT=3;UNTIL=20270101', 'FREQ=DAILY;INTERVAL=0',
    'FREQ=DAILY;RSCALE=HEBREW', 'FREQ=DAILY;SKIP=FORWARD', 'FREQ=WEEKLY;BYDAY=XX', 'COUNT=3', 'FREQ=DAILY;FREQ=DAILY', 'nonsense', 'FREQ=DAILY;UNTIL=soon', 'FREQ=YEARLY;BYDAY=2MO']) {
    assert.equal(rule(text), null, text);
  }
});
