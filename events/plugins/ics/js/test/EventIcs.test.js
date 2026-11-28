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
    'events.sources': [{ provider: 'ics', ref: '7A1F@icloud.com' }], 'ics.location': 'Casa de Ana', 'ics.x-apple-travel-advisory-behavior': 'AUTOMATIC'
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
  assert.deepEqual(EventIcs.read(text).events, events);
});

test('round trip: a vendor property is kept in an ics extension and written back, and the properties the plugin owns are never written from one', () => {
  const { events } = EventIcs.read('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a\nDTSTART:20261201T090000\nX-GOOGLE-CONFERENCE:https://meet.example/a\;b\nCOMMENT:one\nCOMMENT:two\nEND:VEVENT\nEND:VCALENDAR');
  assert.deepEqual([events[0]['ics.x-google-conference'], events[0]['ics.comment']], ['https://meet.example/a\;b', ['one', 'two']]);
  const again = EventIcs.read(write(events).text).events;
  assert.deepEqual(again, events);
  const [vevent] = veventOf(write([{ uid: 'b', start: '2026-12-01T09:00:00', 'ics.dtstart': '20000101T000000', 'ics.uid': 'other', 'ics.x-ok': 'yes', 'ics.not a name': 'no' }]).text);
  assert.deepEqual(vevent.properties.map(property => property.name), ['UID', 'DTSTAMP', 'DTSTART', 'X-OK']);
});
