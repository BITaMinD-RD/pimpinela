import test from 'node:test';
import assert from 'node:assert/strict';
import { EventIcs } from '../EventIcs.js';
import { Ics } from '../Ics.js';
import { CalendarEvent } from 'pimpinela-events/CalendarEvent.js';

const NOW = '2026-11-28T12:00:00Z';
const write = (events, options = {}) => EventIcs.file(events, { now: NOW, ...options });
const lines = text => text.split('\r\n').slice(0, -1);
const veventOf = text => Ics.parse(text)[0].components.filter(component => component.name === 'VEVENT');
const line = (component, name) => Ics.first(component, name);
const render = property => property && `${property.name}${Object.entries(property.params).map(([key, value]) => `;${key}=${value}`).join('')}:${property.value}`;
/** What a read gives, with the `calendarIds` a store would add, as the store would check it */
const valid = event => CalendarEvent.check({ id: 'x', calendarIds: { c1: true }, ...event }, undefined);

const MATCH = {
  '@type': 'Event', uid: 'match1@x', title: 'Barça – Madrid, jornada 10', description: 'Line one\nLine two; with, punctuation', start: '2026-12-13T16:15:00', timeZone: 'Europe/Madrid', duration: 'PT1H45M',
  status: 'confirmed', privacy: 'public', freeBusyStatus: 'busy', priority: 5, sequence: 3, color: 'tomato', keywords: { sport: true, football: true },
  created: '2026-10-01T08:00:00Z', updated: '2026-11-20T09:30:00Z', 'events.sources': [{ provider: 'ics', ref: 'match1@x' }]
};

test('file: now can be a UTCDateTime text or a Date, which gives the same DTSTAMP with the milliseconds dropped', () => {
  const event = { uid: 'n@x', title: 'N', start: '2026-12-13T16:15:00', timeZone: 'Europe/Madrid' };
  const stamp = now => render(line(veventOf(EventIcs.file([event], { now }).text)[0], 'DTSTAMP'));
  assert.equal(stamp(NOW), 'DTSTAMP:20261128T120000Z');
  assert.equal(stamp(new Date('2026-11-28T12:00:00.789Z')), 'DTSTAMP:20261128T120000Z');
  assert.match(stamp(undefined), /^DTSTAMP:\d{8}T\d{6}Z$/);
});

test('file: an event with a zone is a VEVENT with its times as TZID, its fields as properties and the calendar header; CRLF all through', () => {
  const { text, leftOut, invalid } = write([MATCH], { calendar: { name: 'My games', description: 'All of them', color: '#aa0000', timeZone: 'Europe/Madrid' } });
  assert.deepEqual([leftOut, invalid], [[], []]);
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Pimpinela//events ics plugin//EN\r\nCALSCALE:GREGORIAN\r\n'));
  assert.ok(text.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n') && !/[^\r]\n/.test(text));
  const [calendar] = Ics.parse(text);
  assert.deepEqual(['NAME', 'X-WR-CALNAME', 'DESCRIPTION', 'COLOR', 'X-WR-TIMEZONE'].map(name => Ics.unescape(line(calendar, name).value)), ['My games', 'My games', 'All of them', '#aa0000', 'Europe/Madrid']);
  const [event] = veventOf(text);
  assert.deepEqual(['UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'SUMMARY', 'DESCRIPTION', 'STATUS', 'CLASS', 'TRANSP', 'PRIORITY', 'SEQUENCE', 'COLOR', 'CREATED', 'LAST-MODIFIED', 'CATEGORIES'].map(name => render(line(event, name))), [
    'UID:match1@x', 'DTSTAMP:20261120T093000Z', 'DTSTART;TZID=Europe/Madrid:20261213T161500', 'DTEND;TZID=Europe/Madrid:20261213T180000', 'SUMMARY:Barça – Madrid\\, jornada 10',
    'DESCRIPTION:Line one\\nLine two\; with\\, punctuation', 'STATUS:CONFIRMED', 'CLASS:PUBLIC', 'TRANSP:OPAQUE', 'PRIORITY:5', 'SEQUENCE:3', 'COLOR:tomato', 'CREATED:20261001T080000Z',
    'LAST-MODIFIED:20261120T093000Z', 'CATEGORIES:sport,football']);
});

test('file: UTC is a Z, no zone is floating, all day is a date with the exclusive end, and secret is CONFIDENTIAL; DTSTAMP is the option when the event has no dates of its own', () => {
  const { text } = write([
    { uid: 'a', title: 'UTC', start: '2026-12-13T16:15:00', timeZone: 'Etc/UTC', duration: 'PT30M', privacy: 'secret', freeBusyStatus: 'free' },
    { uid: 'b', title: 'Floating', start: '2026-12-13T16:15:00', timeZone: null, duration: 'P1DT2H' },
    { uid: 'c', title: 'All day', start: '2026-12-13T00:00:00', timeZone: null, showWithoutTime: true, duration: 'P3D' },
    { uid: 'd', title: 'Half a day more', start: '2026-12-13T00:00:00', showWithoutTime: true, duration: 'P1DT12H' },
    { uid: 'e', title: 'All day, no length', start: '2026-12-13T00:00:00', showWithoutTime: true, timeZone: 'Europe/Madrid' }
  ]);
  const [a, b, c, d, e] = veventOf(text);
  assert.deepEqual([a, b, c, d, e].map(event => [line(event, 'DTSTART'), line(event, 'DTEND')].map(render)), [
    ['DTSTART:20261213T161500Z', 'DTEND:20261213T164500Z'], ['DTSTART:20261213T161500', 'DTEND:20261214T181500'],
    ['DTSTART;VALUE=DATE:20261213', 'DTEND;VALUE=DATE:20261216'], ['DTSTART;VALUE=DATE:20261213', 'DTEND;VALUE=DATE:20261215'], ['DTSTART;VALUE=DATE:20261213', undefined]
  ]);
  assert.deepEqual([render(line(a, 'CLASS')), render(line(a, 'TRANSP')), render(line(a, 'DTSTAMP'))], ['CLASS:CONFIDENTIAL', 'TRANSP:TRANSPARENT', 'DTSTAMP:20261128T120000Z']);
});

test('file: a start with no duration has no DTEND, PT0S has an end equal to the start, and the days of a duration are nominal across a clock change', () => {
  const { text } = write([
    { uid: 'a', start: '2026-12-13T16:15:00', timeZone: 'Europe/Madrid' },
    { uid: 'b', start: '2026-12-13T16:15:00', timeZone: 'Europe/Madrid', duration: 'PT0S' },
    { uid: 'c', start: '2027-03-27T09:00:00', timeZone: 'Europe/Madrid', duration: 'P1D' },
    { uid: 'd', start: '2027-03-27T22:00:00', timeZone: 'Europe/Madrid', duration: 'PT7H' }
  ]);
  assert.deepEqual(veventOf(text).map(event => render(line(event, 'DTEND'))), [
    undefined, 'DTEND;TZID=Europe/Madrid:20261213T161500', 'DTEND;TZID=Europe/Madrid:20270328T090000', 'DTEND;TZID=Europe/Madrid:20270328T060000']);
});

test('file: an event with no start is left out and listed, never given one, and so are the floating ones and those anchored on their end; one that cannot be read is invalid', () => {
  const { text, leftOut, invalid } = write([
    { id: 'shower', uid: 'shower@x', duration: 'PT20M' }, { id: 'trip', uid: 'trip@x', 'events.end': '2026-12-13T16:15:00', duration: 'PT1H' },
    { id: 'ok', uid: 'ok@x', start: '2026-12-13T16:15:00' }, { id: 'bad zone', start: '2026-12-13T16:15:00', timeZone: 'Nowhere/Land' },
    { id: 'bad duration', start: '2026-12-13T16:15:00', duration: 'soon' }, { id: 'bad start', start: 'tomorrow' }]);
  assert.deepEqual(leftOut, ['shower', 'trip']);
  assert.deepEqual(invalid, ['bad zone', 'bad duration', 'bad start']);
  assert.deepEqual(veventOf(text).map(event => line(event, 'UID').value), ['ok@x']);
  assert.deepEqual(write([]).leftOut, []);
  assert.equal(Ics.parse(write([]).text)[0].components.length, 0, 'a file with no events is still a calendar');
});

test('file: the id is the uid when the event has none, the role goes as text and the route as JSON, and an alert is a VALARM with its id', () => {
  const route = [{ '@type': 'Location', name: 'Home, sweet; home', coordinates: 'geo:41.38,2.12' }, { '@type': 'Location', name: 'Camp Nou' }];
  const { text } = write([{ id: 'e1', start: '2026-12-13T16:15:00', title: 'Game', 'events.role': 'trip', 'events.route': route,
    alerts: { early: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT30M' }, action: 'display' },
      end: { trigger: { offset: 'PT5M', relativeTo: 'end' }, action: 'email' }, at: { trigger: { '@type': 'AbsoluteTrigger', when: '2026-12-13T08:00:00Z' } }, broken: { trigger: { offset: 'soon' } } } }]);
  const [event] = veventOf(text);
  assert.equal(line(event, 'UID').value, 'e1');
  assert.equal(render(line(event, 'X-PIM-ROLE')), 'X-PIM-ROLE:trip');
  assert.deepEqual(JSON.parse(Ics.unescape(line(event, 'X-PIM-ROUTE').value)), route);
  assert.deepEqual(event.components.map(alarm => alarm.properties.map(render)), [
    ['UID:early', 'ACTION:DISPLAY', 'TRIGGER:-PT30M', 'DESCRIPTION:Game'],
    ['UID:end', 'ACTION:EMAIL', 'TRIGGER;RELATED=END:PT5M', 'SUMMARY:Game', 'DESCRIPTION:Game'],
    ['UID:at', 'ACTION:DISPLAY', 'TRIGGER;VALUE=DATE-TIME:20261213T080000Z', 'DESCRIPTION:Game']]);
});

test('read: a file from a phone calendar gives events that pass the validation of CalendarEvent, with the UID as a source and the times as they were written', () => {
  const file = [
    'BEGIN:VCALENDAR', 'PRODID:-//Apple Inc.//macOS 14.0//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Family', 'X-APPLE-CALENDAR-COLOR:#1BADF8', 'X-WR-TIMEZONE:Europe/Madrid',
    'BEGIN:VTIMEZONE', 'TZID:Europe/Madrid', 'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'END:STANDARD', 'END:VTIMEZONE',
    'BEGIN:VEVENT', 'UID:7A1F@icloud.com', 'DTSTAMP:20261101T100000Z', 'DTSTART;TZID=Europe/Madrid:20261213T161500', 'DTEND;TZID=Europe/Madrid:20261213T180000',
    'SUMMARY:Cena\\, con los de siempre', 'DESCRIPTION:Reservar a las 21h\\nTraer vino', 'LOCATION:Casa de Ana', 'STATUS:CONFIRMED', 'TRANSP:OPAQUE', 'SEQUENCE:2', 'X-APPLE-TRAVEL-ADVISORY-BEHAVIOR:AUTOMATIC',
    'BEGIN:VALARM', 'X-WR-ALARMUID:ABC', 'UID:ABC', 'TRIGGER:-PT15M', 'ATTACH;VALUE=URI:Chord', 'ACTION:AUDIO', 'END:VALARM', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:7A20@icloud.com', 'DTSTAMP:20261101T100000Z', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261226', 'SUMMARY:Navidad', 'CLASS:PRIVATE', 'CATEGORIES:Family,Holiday', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:7A21@icloud.com', 'DTSTAMP:20261101T100000Z', 'DTSTART:20261231T230000Z', 'DURATION:PT90M', 'SUMMARY:Fin de año', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:7A22@icloud.com', 'DTSTART:20261201T090000', 'SUMMARY:Floating, no end', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const { events, calendar, skipped } = EventIcs.read(file);
  assert.deepEqual(calendar, { name: 'Family', color: '#1BADF8', timeZone: 'Europe/Madrid' });
  assert.deepEqual(skipped, []);
  assert.deepEqual(events[0], {
    '@type': 'Event', uid: '7A1F@icloud.com', title: 'Cena, con los de siempre', description: 'Reservar a las 21h\nTraer vino', status: 'confirmed', freeBusyStatus: 'busy', sequence: 2,
    start: '2026-12-13T16:15:00', timeZone: 'Europe/Madrid', duration: 'PT1H45M',
    alerts: { ABC: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT15M' }, action: 'display' } },
    'events.sources': [{ provider: 'ics', ref: '7A1F@icloud.com' }], locations: { l1: { '@type': 'Location', name: 'Casa de Ana' } }, 'ics.x-apple-travel-advisory-behavior': 'AUTOMATIC'
  });
  assert.deepEqual(events[1], { '@type': 'Event', uid: '7A20@icloud.com', title: 'Navidad', privacy: 'private', keywords: { Family: true, Holiday: true },
    start: '2026-12-24T00:00:00', timeZone: null, showWithoutTime: true, duration: 'P2D', 'events.sources': [{ provider: 'ics', ref: '7A20@icloud.com' }] });
  assert.deepEqual([events[2].start, events[2].timeZone, events[2].duration], ['2026-12-31T23:00:00', 'Etc/UTC', 'PT90M'], 'a DURATION is kept as the file says it');
  assert.deepEqual([events[3].start, events[3].timeZone, events[3].duration], ['2026-12-01T09:00:00', null, undefined], 'no end is no length, as MODEL 2.3 says');
  for (const event of events) assert.deepEqual(valid(event), [], event.uid);
});

test('read: a floating end, an all-day event with no end, a zone nobody knows, a start in another zone from the end, and what has no time at all', () => {
  const file = (...vevents) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...vevents.flatMap(body => ['BEGIN:VEVENT', ...body, 'END:VEVENT']), 'END:VCALENDAR'].join('\n');
  const { events, skipped } = EventIcs.read(file(
    ['UID:a', 'DTSTART;VALUE=DATE:20261224', 'SUMMARY:One day'],
    ['UID:b', 'DTSTART;TZID=Customized Time Zone:20261224T100000', 'DTEND;TZID=Customized Time Zone:20261224T110000'],
    ['UID:c', 'DTSTART;TZID=Europe/Madrid:20261224T100000', 'DTEND:20261224T120000Z'],
    ['UID:d', 'DURATION:PT20M', 'SUMMARY:Shower'],
    ['UID:e', 'SUMMARY:Nothing'], ['SUMMARY:No uid, no start'], ['UID:f', 'DTSTART:soon']));
  assert.deepEqual(events.map(event => [event.uid, event.start, event.timeZone, event.duration]), [
    ['a', '2026-12-24T00:00:00', null, 'P1D'], ['b', '2026-12-24T10:00:00', null, 'PT1H'], ['c', '2026-12-24T10:00:00', 'Europe/Madrid', 'PT3H'], ['d', undefined, undefined, 'PT20M']]);
  assert.equal(events[1]['ics.tzid'], 'Customized Time Zone', 'the zone that could not be found is kept');
  assert.deepEqual(skipped, ['e', '#6', 'f']);
  for (const event of events) assert.deepEqual(valid(event), [], event.uid);
  assert.throws(() => EventIcs.read('nothing'), /no VCALENDAR/);
  assert.throws(() => EventIcs.read('BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR'));
});

test('round trip: events with a zone, in UTC, zoneless and all day, with their fields, alerts, role and route, come back equal', () => {
  const route = [{ '@type': 'Location', name: 'Home' }, { '@type': 'Location', name: 'Camp Nou' }];
  const events = [
    MATCH,
    { '@type': 'Event', uid: 'u2@x', title: 'UTC', start: '2026-12-13T16:15:00', timeZone: 'Etc/UTC', duration: 'PT30M', 'events.sources': [{ provider: 'ics', ref: 'u2@x' }] },
    { '@type': 'Event', uid: 'u3@x', title: 'Floating', start: '2026-12-13T16:15:00', timeZone: null, duration: 'P1DT2H', 'events.sources': [{ provider: 'ics', ref: 'u3@x' }] },
    { '@type': 'Event', uid: 'u4@x', title: 'All day', start: '2026-12-13T00:00:00', timeZone: null, showWithoutTime: true, duration: 'P3D', 'events.sources': [{ provider: 'ics', ref: 'u4@x' }] },
    { '@type': 'Event', uid: 'u5@x', start: '2026-12-13T16:15:00', timeZone: 'Europe/Madrid', 'events.sources': [{ provider: 'ics', ref: 'u5@x' }] },
    { '@type': 'Event', uid: 'u6@x', title: 'Trip', start: '2026-12-13T16:15:00', timeZone: 'Europe/Madrid', duration: 'PT3H', 'events.role': 'trip', 'events.route': route,
      alerts: { a1: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: '-PT30M' }, action: 'display' }, a2: { '@type': 'Alert', trigger: { '@type': 'OffsetTrigger', offset: 'PT0S', relativeTo: 'end' }, action: 'email' },
        a3: { '@type': 'Alert', trigger: { '@type': 'AbsoluteTrigger', when: '2026-12-13T08:00:00Z' }, action: 'display', acknowledged: '2026-12-13T08:01:00Z' } },
      'events.sources': [{ provider: 'ics', ref: 'u6@x' }], 'ics.x-vendor': 'kept' }
  ];
  const { text } = write(events);
  const { created, updated, ...stored } = MATCH;
  assert.deepEqual(EventIcs.read(text).events, [{ ...stored, 'ics.created': '20261001T080000Z', 'ics.last-modified': '20261120T093000Z' }, ...events.slice(1)], 'the store sets created and updated, not the file');
});

test('round trip: a vendor property is kept in an ics extension and written back, and the properties the plugin owns are never written from one', () => {
  const { events } = EventIcs.read('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a\nDTSTART:20261201T090000\nX-GOOGLE-CONFERENCE:https://meet.example/a\;b\nCOMMENT:one\nCOMMENT:two\nEND:VEVENT\nEND:VCALENDAR');
  assert.deepEqual([events[0]['ics.x-google-conference'], events[0]['ics.comment']], ['https://meet.example/a\;b', ['one', 'two']]);
  const again = EventIcs.read(write(events).text).events;
  assert.deepEqual(again, events);
  const [vevent] = veventOf(write([{ uid: 'b', start: '2026-12-01T09:00:00', 'ics.dtstart': '20000101T000000', 'ics.uid': 'other', 'ics.x-ok': 'yes', 'ics.not a name': 'no' }]).text);
  assert.deepEqual(vevent.properties.map(property => property.name), ['UID', 'DTSTAMP', 'DTSTART', 'X-OK']);
});

// ------------------------------------------------------------------------------------------------------------------------------- recurrence

const SWIM = {
  '@type': 'Event', uid: 'swim@x', title: 'Swimming', start: '2026-12-07T18:00:00', timeZone: 'Europe/Madrid', duration: 'PT1H',
  recurrenceRules: [{ '@type': 'RecurrenceRule', frequency: 'weekly', byDay: [{ '@type': 'NDay', day: 'mo' }], until: '2027-03-01T18:00:00' }],
  recurrenceOverrides: {
    '2026-12-14T18:00:00': { excluded: true }, '2026-12-21T18:00:00': { title: 'Swimming, gala', start: '2026-12-21T19:30:00', duration: 'PT2H' },
    '2026-12-28T18:00:00': { excluded: true }, '2027-01-02T10:00:00': {}, '2027-01-09T10:00:00': { title: 'Extra' }
  },
  'events.sources': [{ provider: 'ics', ref: 'swim@x' }]
};

test('file: a repeated event is one VEVENT with its RRULE, an EXDATE for the times taken out, an RDATE for the added ones and a VEVENT with RECURRENCE-ID for each changed one', () => {
  const { text } = write([SWIM]);
  const [master, ...changes] = veventOf(text);
  assert.deepEqual(['DTSTART', 'RRULE', 'EXDATE', 'RDATE'].map(name => render(line(master, name))), [
    'DTSTART;TZID=Europe/Madrid:20261207T180000', 'RRULE:FREQ=WEEKLY;UNTIL=20270301T170000Z;BYDAY=MO', 'EXDATE;TZID=Europe/Madrid:20261214T180000,20261228T180000',
    'RDATE;TZID=Europe/Madrid:20270102T100000,20270109T100000']);
  assert.equal(changes.length, 2);
  assert.deepEqual(changes.map(change => ['UID', 'RECURRENCE-ID', 'DTSTART', 'DTEND', 'SUMMARY'].map(name => render(line(change, name)))), [
    ['UID:swim@x', 'RECURRENCE-ID;TZID=Europe/Madrid:20261221T180000', 'DTSTART;TZID=Europe/Madrid:20261221T193000', 'DTEND;TZID=Europe/Madrid:20261221T213000', 'SUMMARY:Swimming\\, gala'],
    ['UID:swim@x', 'RECURRENCE-ID;TZID=Europe/Madrid:20270109T100000', 'DTSTART;TZID=Europe/Madrid:20270109T100000', 'DTEND;TZID=Europe/Madrid:20270109T110000', 'SUMMARY:Extra']]);
  assert.equal(line(changes[0], 'RRULE'), undefined, 'a change does not repeat');
});

test('round trip: the rules that only RFC 5545 has (a set position, the weeks of the year, hours, a frequency below a day) are rules of the event and not text', () => {
  const rules = ['FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', 'FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO;WKST=SU', 'FREQ=YEARLY;INTERVAL=3;COUNT=10;BYYEARDAY=1,100,200', 'FREQ=HOURLY;INTERVAL=3;BYMINUTE=0,30',
    'FREQ=DAILY;BYHOUR=9,17;BYMINUTE=0;BYSECOND=30', 'FREQ=MINUTELY;INTERVAL=15;COUNT=6', 'FREQ=SECONDLY;BYMONTH=3'];
  const text = ['BEGIN:VCALENDAR', ...rules.flatMap((rule, i) => ['BEGIN:VEVENT', `UID:r${i}`, 'DTSTART:20261201T090000', `RRULE:${rule}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\n');
  const { events } = EventIcs.read(text);
  assert.equal(events.length, rules.length);
  for (const event of events) assert.equal(event['ics.rrule'], undefined);
  assert.deepEqual(events.map(event => event.recurrenceRules.length), rules.map(() => 1));
  assert.deepEqual(veventOf(write(events).text).map(vevent => vevent.properties.find(property => property.name === 'RRULE').value), rules);
});

test('round trip: the repeated event comes back with its rule, what is taken out, what is added and what is changed; a rule the package does not understand is kept as text and written back', () => {
  const { events } = EventIcs.read(write([SWIM]).text);
  assert.deepEqual(events, [SWIM]);
  assert.deepEqual(valid(events[0]), []);

  const odd = EventIcs.read('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:odd\nDTSTART:20261201T090000\nRRULE:FREQ=MONTHLY;RSCALE=HEBREW;BYMONTHDAY=1\nRRULE:FREQ=DAILY;COUNT=2\nEXDATE:20261202T090000\nEND:VEVENT\nEND:VCALENDAR').events[0];
  assert.deepEqual(odd.recurrenceRules, [{ '@type': 'RecurrenceRule', frequency: 'daily', count: 2 }]);
  assert.equal(odd['ics.rrule'], 'FREQ=MONTHLY;RSCALE=HEBREW;BYMONTHDAY=1');
  assert.deepEqual(odd.recurrenceOverrides, { '2026-12-02T09:00:00': { excluded: true } });
  const alone = { uid: 'only', start: '2026-12-01T09:00:00', timeZone: null, 'ics.rrule': 'FREQ=MONTHLY;RSCALE=HEBREW;BYMONTHDAY=1' };
  assert.deepEqual(EventIcs.read(write([alone]).text).events[0]['ics.rrule'], alone['ics.rrule']);
  assert.deepEqual(veventOf(write([{ ...alone, recurrenceRules: [{ frequency: 'daily' }] }]).text)[0].properties.filter(property => property.name === 'RRULE').map(property => property.value), ['FREQ=DAILY']);
});

test('read: a Google-like file with a moved time, a cancelled one, a time in UTC for a zoned master, an all-day series and a change whose master is not there', () => {
  const file = [
    'BEGIN:VCALENDAR', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Team', 'X-WR-TIMEZONE:Europe/Madrid',
    'BEGIN:VEVENT', 'DTSTART;TZID=Europe/Madrid:20261201T100000', 'DTEND;TZID=Europe/Madrid:20261201T110000', 'RRULE:FREQ=DAILY;COUNT=5', 'EXDATE;TZID=Europe/Madrid:20261203T100000',
    'DTSTAMP:20261128T120000Z', 'UID:daily@google.com', 'SUMMARY:Stand-up', 'LOCATION:Room 1', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;TZID=Europe/Madrid:20261202T120000', 'DTEND;TZID=Europe/Madrid:20261202T123000', 'DTSTAMP:20261128T120000Z', 'UID:daily@google.com',
    'RECURRENCE-ID;TZID=Europe/Madrid:20261202T100000', 'SUMMARY:Stand-up (moved)', 'LOCATION:Room 1', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;TZID=Europe/Madrid:20261204T100000', 'DTEND;TZID=Europe/Madrid:20261204T110000', 'DTSTAMP:20261128T120000Z', 'UID:daily@google.com',
    'RECURRENCE-ID:20261204T090000Z', 'STATUS:CANCELLED', 'SUMMARY:Stand-up', 'LOCATION:Room 1', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261225', 'DTEND;VALUE=DATE:20261226', 'RRULE:FREQ=YEARLY', 'EXDATE;VALUE=DATE:20271225', 'UID:xmas@google.com', 'SUMMARY:Christmas', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART:20261210T090000Z', 'DTEND:20261210T100000Z', 'DTSTAMP:20261128T120000Z', 'UID:gone@google.com', 'RECURRENCE-ID:20261210T080000Z', 'SUMMARY:Alone', 'END:VEVENT',
    'END:VCALENDAR', ''].join('\r\n');
  const { events } = EventIcs.read(file);
  assert.deepEqual(events.map(event => event.uid), ['daily@google.com', 'xmas@google.com', 'gone@google.com']);
  assert.deepEqual(events[0].recurrenceRules, [{ '@type': 'RecurrenceRule', frequency: 'daily', count: 5 }]);
  assert.deepEqual(events[0].recurrenceOverrides, {
    '2026-12-02T10:00:00': { title: 'Stand-up (moved)', start: '2026-12-02T12:00:00', duration: 'PT30M' },
    '2026-12-03T10:00:00': { excluded: true }, '2026-12-04T10:00:00': { excluded: true }
  });
  assert.deepEqual([events[1].showWithoutTime, events[1].recurrenceRules[0].frequency, events[1].recurrenceOverrides], [true, 'yearly', { '2027-12-25T00:00:00': { excluded: true } }]);
  assert.equal(events[2]['ics.recurrence-id'], '20261210T080000Z', 'with no master it is an event, and says what it was');
  assert.equal(events[2].recurrenceOverrides, undefined);
  for (const event of events) assert.deepEqual(valid(event), [], event.uid);
});

// ------------------------------------------------------------------------------------------------------------------------------- relations

const group = { '@type': 'Relation', relation: { parent: true } };
const rel = (key, gap) => ({ '@type': 'Relation', relation: { [key]: true }, ...(gap && { 'events.gap': gap }) });
const placed = (uid, start, duration, role, relatedTo) => ({
  '@type': 'Event', uid, title: uid, start, timeZone: 'Europe/Madrid', duration, 'events.role': role, relatedTo, 'events.sources': [{ provider: 'ics', ref: uid }]
});
// MODEL 2.6: the day of a match
const GAME_DAY = [
  placed('gameday@x', '2026-12-13T12:00:00', 'PT7H', 'group', undefined),
  placed('out@x', '2026-12-13T12:00:00', 'PT30M', 'trip', { 'gameday@x': group, 'gathering@x': rel('finishtostart') }),
  placed('gathering@x', '2026-12-13T12:30:00', 'PT45M', 'gathering', { 'gameday@x': group, 'match@x': rel('finishtostart', 'PT15M') }),
  placed('match@x', '2026-12-13T13:30:00', 'PT1H45M', 'core', { 'gameday@x': group }),
  placed('shower@x', '2026-12-13T15:15:00', 'PT20M', 'shower', { 'gameday@x': group, 'match@x': rel('starttofinish') }),
  placed('back@x', '2026-12-13T15:35:00', 'PT30M', 'trip', { 'gameday@x': group, 'shower@x': rel('starttofinish') })
].map(event => (event.relatedTo ? event : { ...event, relatedTo: undefined })).map(event => Object.fromEntries(Object.entries(event).filter(([, value]) => value !== undefined)));

test('file: the relations of a match day are RELATED-TO as RFC 9253 puts them: on the one that goes before, with the key marked when it is written on the other event', () => {
  const [, out, gathering, match, shower, back] = veventOf(write(GAME_DAY).text);
  const related = event => event.properties.filter(property => property.name === 'RELATED-TO').map(render);
  assert.deepEqual(related(out), ['RELATED-TO;RELTYPE=PARENT:gameday@x', 'RELATED-TO;RELTYPE=FINISHTOSTART:gathering@x']);
  assert.deepEqual(related(gathering), ['RELATED-TO;RELTYPE=PARENT:gameday@x', 'RELATED-TO;RELTYPE=FINISHTOSTART;GAP=PT15M:match@x']);
  assert.deepEqual(related(match), ['RELATED-TO;RELTYPE=PARENT:gameday@x', 'RELATED-TO;RELTYPE=FINISHTOSTART;X-PIM-KEY=starttofinish:shower@x'], 'nothing is written on the match for itself, but for the shower');
  assert.deepEqual(related(shower), ['RELATED-TO;RELTYPE=PARENT:gameday@x', 'RELATED-TO;RELTYPE=FINISHTOSTART;X-PIM-KEY=starttofinish:back@x']);
  assert.deepEqual(related(back), ['RELATED-TO;RELTYPE=PARENT:gameday@x']);
});

test('round trip: the match day comes back with every relation on the event it was on, with its gap, and a relation that would have to be written on an event that is not in the file', () => {
  assert.deepEqual(EventIcs.read(write(GAME_DAY).text).events, GAME_DAY);
  const noShower = write(GAME_DAY.filter(event => event.uid !== 'shower@x'));
  assert.deepEqual(EventIcs.read(noShower.text).events.map(event => event.relatedTo?.['match@x']), [undefined, undefined, rel('finishtostart', 'PT15M'), undefined, undefined],
    'the shower is not in the file, so what it carried on the match is not written');
  assert.deepEqual(EventIcs.read(noShower.text).events[4].relatedTo, { 'gameday@x': group }, 'and the trip back, which had to be written on the shower, loses its relation to it');
});

test('read: relations of a file from another application are read as they say, with the parent as the default', () => {
  const { events } = EventIcs.read([
    'BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'UID:t1', 'DTSTART:20261201T090000Z', 'DURATION:PT2H', 'RELATED-TO;RELTYPE=FINISHTOSTART;GAP=PT1H:t2', 'RELATED-TO:t0', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:t2', 'DTSTART:20261201T120000Z', 'DURATION:PT2H', 'RELATED-TO;RELTYPE=DEPENDS-ON:t1', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
  assert.deepEqual(events[0].relatedTo, { t2: rel('finishtostart', 'PT1H'), t0: group });
  assert.deepEqual(events[1].relatedTo, { t1: rel('depends-on') });
  for (const event of events) assert.deepEqual(valid(event), [], event.uid);
});

// ------------------------------------------------------------------------------------------------------------------------------- places, people and links

const link = (id) => ({ '@type': 'Link', href: `urn:pim:contacts:${id}`, rel: 'describedby', contentType: 'application/jscontact+json' });
const DEPOT = { uid: 'depot@x', title: 'Collection', start: '2026-12-13T09:00:00', timeZone: 'Europe/Madrid', 'events.sources': [{ provider: 'ics', ref: 'depot@x' }] };
const resolver = entries => id => entries[id] ?? null;

test('file: a reference to a contact is written with what the entry says now, and its id goes in a parameter; without a resolver the copy in the event is written', () => {
  const event = { ...DEPOT, locations: {
    l1: { '@type': 'Location', name: 'Old depot name', coordinates: 'geo:1.5,2.5', links: { k1: link('depot') } }, l2: { '@type': 'Location', name: 'Second place is lost' } },
  participants: { p1: { '@type': 'Participant', name: 'Old name', kind: 'individual', roles: { attendee: true }, links: { k1: link('vega') } } } };
  const resolve = resolver({ depot: { name: 'North Depot, Gate 2', geo: { lat: 41.38, lon: 2.12 } }, vega: { name: 'Vega Ruiz', email: 'vega@club.example', kind: 'group' } });
  const [resolved] = veventOf(write([event], { resolve }).text);
  assert.deepEqual(['LOCATION', 'GEO', 'ATTENDEE'].map(name => render(line(resolved, name))), [
    'LOCATION;X-PIM-CONTACT=depot:North Depot\\, Gate 2', 'GEO:41.38;2.12', 'ATTENDEE;CN=Vega Ruiz;CUTYPE=GROUP;X-PIM-CONTACT=vega:mailto:vega@club.example']);
  assert.equal(resolved.properties.filter(property => property.name === 'LOCATION').length, 1);
  const [copy] = veventOf(write([event]).text);
  assert.deepEqual(['LOCATION', 'GEO', 'ATTENDEE'].map(name => render(line(copy, name))), [
    'LOCATION;X-PIM-CONTACT=depot:Old depot name', 'GEO:1.5;2.5', 'ATTENDEE;CN=Old name;CUTYPE=INDIVIDUAL;X-PIM-CONTACT=vega:urn:pim:contacts:vega']);
  const [unknown] = veventOf(write([event], { resolve: () => undefined }).text);
  assert.equal(render(line(unknown, 'LOCATION')), 'LOCATION;X-PIM-CONTACT=depot:Old depot name');
});

test('round trip: locations, virtual locations, links and participants (owner, chair, optional, informational, with status and a reference) come back as they were', () => {
  const event = { ...DEPOT, links: { k1: { '@type': 'Link', href: 'https://club.example/match', rel: 'alternate' }, k2: { '@type': 'Link', href: 'https://club.example/map.pdf', contentType: 'application/pdf' } },
    locations: { l1: { '@type': 'Location', name: 'North Depot', coordinates: 'geo:41.38,2.12', links: { k1: link('depot') } } },
    virtualLocations: { v1: { '@type': 'VirtualLocation', uri: 'https://meet.example/abc', name: 'Video call', features: { video: true, audio: true } } },
    participants: {
      p1: { '@type': 'Participant', name: 'Ana Gil', email: 'ana@club.example', kind: 'individual', roles: { owner: true, attendee: true }, participationStatus: 'accepted' },
      p2: { '@type': 'Participant', name: 'Beto', email: 'beto@club.example', roles: { chair: true, attendee: true }, expectReply: true },
      p3: { '@type': 'Participant', email: 'cris@club.example', roles: { optional: true, attendee: true }, participationStatus: 'tentative' },
      p4: { '@type': 'Participant', name: 'Press', kind: 'group', roles: { informational: true }, links: { k1: link('press') } },
      p5: { '@type': 'Participant', name: 'Pitch 2', kind: 'location', roles: { attendee: true } },
      p6: { '@type': 'Participant', email: 'boss@club.example', roles: { owner: true } } } };
  const { text } = write([event]);
  assert.deepEqual(veventOf(text)[0].properties.filter(property => ['ORGANIZER', 'ATTENDEE'].includes(property.name)).map(property => `${property.name} ${property.value}`), [
    'ORGANIZER mailto:ana@club.example', 'ATTENDEE mailto:ana@club.example', 'ATTENDEE mailto:beto@club.example', 'ATTENDEE mailto:cris@club.example', 'ATTENDEE urn:pim:contacts:press',
    'ATTENDEE urn:pim:participant:p5', 'ORGANIZER mailto:boss@club.example']);
  const [read] = EventIcs.read(text).events;
  assert.deepEqual(read.participants, event.participants);
  assert.deepEqual([read.locations, read.virtualLocations, read.links], [event.locations, event.virtualLocations, event.links]);
  assert.deepEqual(valid(read), []);
});

test('read: LOCATION and GEO of a calendar application, an attendee list with ROLE and PARTSTAT, a URL and attachments (a binary one is not read)', () => {
  const { events } = EventIcs.read([
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:m', 'DTSTART:20261213T090000Z', 'LOCATION:Camp Nou\\, Barcelona', 'GEO:41.3809;2.1228', 'URL:https://club.example/m',
    'ATTACH;FMTTYPE=application/pdf:https://club.example/a.pdf', 'ATTACH;ENCODING=BASE64;VALUE=BINARY:AAAA', 'ORGANIZER;CN="Gil, Ana":mailto:Ana@club.example',
    'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=TRUE;CN=Ana:mailto:ana@club.example', 'ATTENDEE;ROLE=OPT-PARTICIPANT;PARTSTAT=DECLINED:mailto:dani@club.example',
    'CONFERENCE;VALUE=URI;FEATURE=AUDIO,VIDEO,SOMETHING;LABEL=Call:https://meet.example/x', 'END:VEVENT', 'GEO:1;2', 'END:VCALENDAR'].join('\r\n'));
  assert.deepEqual(events[0].locations, { l1: { '@type': 'Location', name: 'Camp Nou, Barcelona', coordinates: 'geo:41.3809,2.1228' } });
  assert.deepEqual(events[0].links, { k1: { '@type': 'Link', href: 'https://club.example/m', rel: 'alternate' }, k2: { '@type': 'Link', href: 'https://club.example/a.pdf', contentType: 'application/pdf' } });
  assert.deepEqual(events[0].participants, {
    p1: { '@type': 'Participant', name: 'Gil, Ana', email: 'Ana@club.example', kind: 'individual', participationStatus: 'accepted', expectReply: true, roles: { owner: true, attendee: true } },
    p2: { '@type': 'Participant', email: 'dani@club.example', participationStatus: 'declined', roles: { optional: true, attendee: true } } });
  assert.deepEqual(events[0].virtualLocations.v1.features, { audio: true, video: true });
  assert.deepEqual(valid(events[0]), []);
});

test('round trip: a location with only coordinates, and a participant that can be written only by its name', () => {
  const event = { ...DEPOT, locations: { l1: { '@type': 'Location', coordinates: 'geo:41.38,2.12' } }, participants: { p1: { '@type': 'Participant', roles: {} }, who: { '@type': 'Participant', name: 'Who', roles: { attendee: true } } } };
  const { text } = write([event]);
  assert.equal(line(veventOf(text)[0], 'LOCATION'), undefined);
  assert.deepEqual(EventIcs.read(text).events[0].locations, event.locations);
  assert.deepEqual(EventIcs.read(text).events[0].participants, { who: event.participants.who }, 'one with nothing to write is not written, and the id of the other comes back');
});

// ------------------------------------------------------------------------------------------------------------------------------- groups as one event

test('file: with groupsAsOne the match day is one VEVENT from the leaving of home to the coming back, with the group event giving the rest and the members not written', () => {
  const day = GAME_DAY.map(event => (event.uid === 'gameday@x' ? { ...event, title: 'Match day: Barça – Madrid', description: 'The whole day', start: '2026-12-13T00:00:00', duration: 'P1D' } : event));
  const { text, leftOut, collapsed } = write(day, { groupsAsOne: true });
  const events = veventOf(text);
  assert.deepEqual([leftOut, collapsed, events.length], [[], ['gameday@x'], 1]);
  assert.deepEqual(['UID', 'DTSTART', 'DTEND', 'SUMMARY', 'DESCRIPTION', 'X-PIM-ROLE'].map(name => render(line(events[0], name))), [
    'UID:gameday@x', 'DTSTART;TZID=Europe/Madrid:20261213T120000', 'DTEND;TZID=Europe/Madrid:20261213T160500', 'SUMMARY:Match day: Barça – Madrid', 'DESCRIPTION:The whole day', 'X-PIM-ROLE:group']);
  assert.equal(line(events[0], 'RELATED-TO'), undefined);
  assert.equal(write(day).collapsed.length, 0, 'without the option they are all written');
  assert.equal(veventOf(write(day).text).length, 6);
});

test('file: groupsAsOne can be a function that chooses the groups: the one it says no to goes as its members, each with its RELATED-TO to the group', () => {
  const session = (uid, start) => ({ '@type': 'Event', uid, title: uid, start, timeZone: 'Europe/Madrid', duration: 'PT1H', relatedTo: { 'weekend@x': { '@type': 'Relation', relation: { parent: true } } } });
  const weekend = [session('fp1@x', '2026-12-11T12:30:00'), session('race@x', '2026-12-13T15:00:00')];
  const { text, collapsed } = write([...weekend, ...GAME_DAY], { groupsAsOne: uid => uid !== 'weekend@x' });
  assert.deepEqual(collapsed, ['gameday@x'], 'the day is still one event');
  const events = veventOf(text);
  assert.equal(events.length, 3, 'the day and the two sessions');
  assert.deepEqual(events.map(event => [render(line(event, 'UID')), render(line(event, 'RELATED-TO'))]).filter(([, related]) => related).sort(), [['UID:fp1@x', 'RELATED-TO;RELTYPE=PARENT:weekend@x'], ['UID:race@x', 'RELATED-TO;RELTYPE=PARENT:weekend@x']]);
  assert.deepEqual(write(weekend, { groupsAsOne: true }).collapsed, ['weekend@x'], 'with true the weekend would be one event');
});

test('file: a group with no event of its own gets the uid and the title of its core member; the envelope is in the zone of the first, and all day if all its members are', () => {
  const members = GAME_DAY.filter(event => event.uid !== 'gameday@x');
  const [one] = veventOf(write(members, { groupsAsOne: true }).text);
  assert.deepEqual(['UID', 'SUMMARY'].map(name => render(line(one, name))), ['UID:gameday@x', 'SUMMARY:match@x']);
  assert.equal(line(one, 'X-PIM-ROLE'), undefined, 'a header made up by the writer has no role');
  const [headed] = veventOf(write(GAME_DAY, { groupsAsOne: true }).text);
  assert.equal(render(line(headed, 'X-PIM-ROLE')), 'X-PIM-ROLE:group', 'a header that is in the list keeps its role');
  const mixed = [
    { uid: 'a', title: 'A', start: '2026-12-13T10:00:00', timeZone: 'Etc/UTC', duration: 'PT1H', relatedTo: { g: group } },
    { uid: 'b', title: 'B', start: '2026-12-13T12:00:00', timeZone: 'Europe/Madrid', duration: 'PT2H', relatedTo: { g: group } }];
  assert.deepEqual(['DTSTART', 'DTEND'].map(name => render(line(veventOf(write(mixed, { groupsAsOne: true }).text)[0], name))), ['DTSTART:20261213T100000Z', 'DTEND:20261213T130000Z']);
  const days = [
    { uid: 'a', start: '2026-12-13T00:00:00', showWithoutTime: true, duration: 'P2D', relatedTo: { g: group } },
    { uid: 'b', start: '2026-12-16T00:00:00', showWithoutTime: true, duration: 'P1D', relatedTo: { g: group } }];
  assert.deepEqual(['DTSTART', 'DTEND'].map(name => render(line(veventOf(write(days, { groupsAsOne: true }).text)[0], name))), ['DTSTART;VALUE=DATE:20261213', 'DTEND;VALUE=DATE:20261217']);
});

test('file: a group with a member that has no start is not written as one: the member is left out and the others go as events of their own; and the group event may be left with no time', () => {
  const unplaced = GAME_DAY.map(event => (event.uid === 'shower@x' ? Object.fromEntries(Object.entries(event).filter(([name]) => name !== 'start')) : event));
  const { text, leftOut, collapsed } = write(unplaced, { groupsAsOne: true });
  assert.deepEqual([leftOut, collapsed], [['shower@x'], []]);
  assert.deepEqual(veventOf(text).map(event => line(event, 'UID').value), ['gameday@x', 'out@x', 'gathering@x', 'match@x', 'back@x']);
  const withoutTime = GAME_DAY.map(event => (event.uid === 'gameday@x' ? { uid: 'gameday@x', title: 'Day', 'events.role': 'group' } : event));
  assert.deepEqual(write(withoutTime, { groupsAsOne: true }).collapsed, ['gameday@x']);
  assert.equal(render(line(veventOf(write(withoutTime, { groupsAsOne: true }).text)[0], 'SUMMARY')), 'SUMMARY:Day');
});

test('file: two groups, a group inside a group (only the inner one is written as one) and an event in no group; the envelope takes the place of the first event of its group', () => {
  const g = (uid, start, parent) => ({ uid, title: uid, start, timeZone: null, duration: 'PT1H', ...(parent && { relatedTo: { [parent]: group } }) });
  const list = [g('solo', '2026-12-01T08:00:00'), g('a1', '2026-12-02T08:00:00', 'A'), g('b1', '2026-12-03T08:00:00', 'B'), g('a2', '2026-12-02T10:00:00', 'A'), g('b2', '2026-12-03T10:00:00', 'B'),
    g('c1', '2026-12-04T08:00:00', 'C'), { ...g('C', '2026-12-04T00:00:00', 'D'), relatedTo: { D: group } }, g('d1', '2026-12-04T09:00:00', 'D')];
  const result = write(list, { groupsAsOne: true });
  assert.deepEqual(result.collapsed.sort(), ['A', 'B', 'C']);
  const events = veventOf(result.text);
  assert.deepEqual(events.map(event => line(event, 'UID').value), ['solo', 'A', 'B', 'C', 'd1'], 'C is collapsed, and stays a member of D, which has a member that is a parent and is not collapsed');
  assert.deepEqual(events[3].properties.filter(property => property.name === 'RELATED-TO').map(render), ['RELATED-TO;RELTYPE=PARENT:D']);
});

// ------------------------------------------------------------------------------------------------------------------------------- folding, escaping and validity

test('a long title and description with accents, commas, semicolons, backslashes, emoji and line breaks are folded in the file at 75 octets and come back whole', () => {
  const description = `Línea uno, con coma; y punto y coma\\ y barra\n${'Ñandú ✓ 日本語 🙂 '.repeat(20)}\n\nlast`;
  const title = `${'Título muy largo, '.repeat(8)}fin`;
  const { text } = write([{ uid: 'long@x', title, description, start: '2026-12-13T16:15:00', timeZone: null }]);
  assert.ok(text.split('\r\n').every(row => new TextEncoder().encode(row).length <= 75));
  assert.ok(text.split('\r\n').some(row => row.startsWith(' ')), 'it was folded');
  const [event] = EventIcs.read(text).events;
  assert.deepEqual([event.title, event.description], [title, description]);
  assert.deepEqual(EventIcs.read(text.replace(/\r\n/g, '\n').replace(/\n /g, '\n\t')).events[0].description, description, 'LF breaks and a tab as the fold read the same');
});

test('everything a round trip gives passes the validation of CalendarEvent once the store has set the calendar, and nothing it gives has a property the store refuses', () => {
  const everything = [SWIM, ...GAME_DAY, DEPOT, MATCH];
  const { events } = EventIcs.read(write(everything).text);
  assert.equal(events.length, everything.length);
  for (const event of events) assert.deepEqual(valid(event), [], event.uid);
  assert.ok(events.every(event => event.id === undefined && event.calendarIds === undefined), 'the caller assigns the calendar');
});

test('the kind of event goes as X-PIM-TYPE and comes back as events.type', () => {
  const { text } = write([{ id: 'm1', start: '2026-12-13T16:15:00', title: 'Game', 'events.type': 'SportsEvent' }]);
  assert.equal(render(line(veventOf(text)[0], 'X-PIM-TYPE')), 'X-PIM-TYPE:SportsEvent');
  assert.equal(EventIcs.read(text).events[0]['events.type'], 'SportsEvent');
});
