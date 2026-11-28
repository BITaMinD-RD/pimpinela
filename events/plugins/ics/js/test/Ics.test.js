import test from 'node:test';
import assert from 'node:assert/strict';
import { Ics } from '../Ics.js';

test('escape and unescape: commas, semicolons, backslashes and line breaks, both ways', () => {
  assert.equal(Ics.escape('Barça, Madrid; 1\\2\nsegundo\r\ntercero'), 'Barça\\, Madrid\; 1\\\\2\\nsegundo\\ntercero');
  assert.equal(Ics.unescape('Barça\\, Madrid\; 1\\\\2\\nsegundo\\Ntercero\\x'), 'Barça, Madrid; 1\\2\nsegundo\ntercero' + 'x');
  const text = 'a,b;c\\d\ne';
  assert.equal(Ics.unescape(Ics.escape(text)), text);
});

test('split: a list is cut at the commas that are not escaped, and what is cut stays escaped', () => {
  assert.deepEqual(Ics.split('a,b\\,c,d'), ['a', 'b\\,c', 'd']);
  assert.deepEqual(Ics.split(''), []);
  assert.deepEqual(Ics.split('a;b', ';'), ['a', 'b']);
  assert.deepEqual(Ics.split('a,'), ['a', '']);
});

test('fold: long lines go in pieces of at most 75 octets, never inside a character, and unfolding gives the line back', () => {
  assert.equal(Ics.fold('SUMMARY:short'), 'SUMMARY:short');
  const long = `SUMMARY:${'ñandú 日本 '.repeat(30)}`;
  const pieces = Ics.fold(long).split('\r\n');
  assert.ok(pieces.length > 1);
  assert.ok(pieces.every(piece => new TextEncoder().encode(piece).length <= 75), 'the space of a continuation counts');
  assert.ok(pieces.slice(1).every(piece => piece.startsWith(' ')));
  assert.deepEqual(Ics.unfold(pieces.join('\r\n')), [long]);
  const exact = `X:${'a'.repeat(73)}`;
  assert.equal(Ics.fold(exact), exact, '75 octets exactly is not folded');
  assert.equal(Ics.fold(`${exact}a`).split('\r\n').length, 2);
});

test('unfold: CRLF, LF and CR, a tab or a space as the fold, a byte order mark and empty lines', () => {
  assert.deepEqual(Ics.unfold('\uFEFFA:1\r\nB:long\r\n  text\r\n\tmore\nC:3\rD:4\r\n\r\n'), ['A:1', 'B:long textmore', 'C:3', 'D:4']);
});

test('parse: components nest, names are upper case, parameters are read with their quotes and the value is left as it is', () => {
  const [calendar] = Ics.parse([
    'begin:vcalendar', 'VERSION:2.0', 'BEGIN:VEVENT', 'uid:a@x', 'DTSTART;TZID=Europe/Madrid:20261230T090000',
    'ATTENDEE;CN="Gil, Ana";CUTYPE=INDIVIDUAL;X-NOTE="a:b;c":mailto:ana@x.example', 'SUMMARY:One\\, two\\nthree', 'DESCRIPTION:', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''
  ].join('\r\n'));
  assert.equal(calendar.name, 'VCALENDAR');
  assert.deepEqual(calendar.properties, [{ name: 'VERSION', params: {}, value: '2.0' }]);
  const [event] = calendar.components;
  assert.deepEqual(event.properties.map(property => property.name), ['UID', 'DTSTART', 'ATTENDEE', 'SUMMARY', 'DESCRIPTION']);
  assert.deepEqual(Ics.first(event, 'DTSTART'), { name: 'DTSTART', params: { TZID: 'Europe/Madrid' }, value: '20261230T090000' });
  assert.deepEqual(Ics.first(event, 'ATTENDEE')?.params, { CN: 'Gil, Ana', CUTYPE: 'INDIVIDUAL', 'X-NOTE': 'a:b;c' });
  assert.equal(Ics.first(event, 'ATTENDEE')?.value, 'mailto:ana@x.example');
  assert.equal(Ics.unescape(Ics.first(event, 'SUMMARY')?.value ?? ''), 'One, two\nthree');
  assert.equal(Ics.first(event, 'DESCRIPTION')?.value, '');
  assert.equal(event.components[0].name, 'VALARM');
  assert.deepEqual(Ics.all(event, 'UID').map(property => property.value), ['a@x']);
});

test('parse: a value may hold colons and semicolons, a parameter may list values, and a line with no colon is skipped', () => {
  const [calendar] = Ics.parse('BEGIN:VCALENDAR\nURL:https://x.example/a?b=1;c=2\nGARBAGE\nMEMBER;X-A="a","b":x\nEND:VCALENDAR');
  assert.equal(Ics.first(calendar, 'URL')?.value, 'https://x.example/a?b=1;c=2');
  assert.equal(calendar.properties.length, 2);
  assert.deepEqual(Ics.first(calendar, 'MEMBER')?.params, { 'X-A': 'a,b' });
});

test('parse: a nesting that is wrong is an error, and a file with no components is an empty list', () => {
  assert.throws(() => Ics.parse('BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR'), /does not close/);
  assert.throws(() => Ics.parse('BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VEVENT'), /never closed/);
  assert.throws(() => Ics.parse('END:VEVENT'), /does not close/);
  assert.deepEqual(Ics.parse(''), []);
  assert.deepEqual(Ics.parse('just some text'), []);
});

test('text: components are written with CRLF, a break at the end, long lines folded and parameters quoted when they need it; reading it gives the same components', () => {
  const calendar = Ics.component('vcalendar', [Ics.property('version', '2.0')], [
    Ics.component('VEVENT', [
      Ics.property('UID', 'a@x'),
      Ics.property('DESCRIPTION', Ics.escape(`Línea uno, con coma\n${'larga '.repeat(30)}`)),
      Ics.property('ATTENDEE', 'mailto:ana@x.example', { CN: 'Gil, Ana', 'X-QUOTE': 'she said "hi"\nbye', 'X-CARET': 'a^b' })
    ])
  ]);
  const text = Ics.text(calendar);
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\n'));
  assert.ok(text.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(text), 'every break is CRLF');
  assert.ok(text.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75));
  assert.match(text, /CN="Gil, Ana"/);
  assert.deepEqual(Ics.parse(text), [calendar]);
  assert.equal(Ics.text([]), '\r\n');
});
