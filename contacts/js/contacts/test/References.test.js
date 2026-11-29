import test from 'node:test';
import assert from 'node:assert/strict';
import { References } from '../References.js';
import { OrganizationsEntry } from '../OrganizationsEntry.js';
import { MasterStore } from '../MasterStore.js';

/** A repository with the entries and the memberships as plain lists, and files by name */
const repo = (data, files = {}) => {
  const self = {
    data: structuredClone(data),
    files: structuredClone(files),
    storeOf: kind => MasterStore.of(self, kind),
    getMaster: async kind => structuredClone(OrganizationsEntry.rolesOf(kind) ? OrganizationsEntry.ofKind(self.data.entries, kind) : self.data[kind] ?? []),
    updateMaster: async (kind, change) => {
      const list = await change(await self.getMaster(kind));
      if (!list) return;
      if (OrganizationsEntry.rolesOf(kind)) self.data.entries = OrganizationsEntry.withKind(self.data.entries, kind, list);
      else self.data[kind] = structuredClone(list);
    },
    updateFile: async (name, change) => { const json = await change(structuredClone(self.files[name] ?? null)); if (json !== undefined) self.files[name] = json; },
    read: async name => structuredClone(self.files[name] ?? null),
    names: async () => Object.keys(self.files),
    remove: async name => { delete self.files[name]; }
  };
  return self;
};

const DATA = {
  entries: [
    { id: 'ops', roles: ['team'], name: 'Operations' },
    { id: 'depot', roles: ['site'], name: 'Depot' },
    { id: 'ana', roles: ['person'], name: 'Ana' }
  ],
  memberships: [
    { id: 'm1', member: 'depot', memberOf: 'ops' },
    { id: 'm2', member: 'ana', memberOf: 'ops' }
  ]
};

const BOOKS = { target: 'teams', file: /^book-.+\.json$/, path: 'rows.*.team', one: 'libro', many: 'libros', summary: 'books' };

test('memberships are in the table to merge and check, but they do not block or get cleaned here: the deletion policy owns them', async () => {
  const links = new References();
  const r = repo(DATA);
  assert.deepEqual(await links.count(r, 'teams', 'ops'), []);
  const summary = { files: [] };
  await links.clean(r, 'teams', 'ops', summary);
  assert.deepEqual(r.data.memberships.map(m => m.id), ['m1', 'm2'], 'the rows are not touched');
});

test('what a file names from outside the memberships blocks, unless that file goes with the deletion; and files lists what a cleans file takes away', async () => {
  const links = new References([BOOKS, { ...BOOKS, file: /^own-.+\.json$/, cleans: 'file' }]);
  const r = repo(DATA, { 'book-1.json': { rows: [{ team: 'ops' }] }, 'own-1.json': { rows: [{ team: 'ops' }] } });
  assert.deepEqual(await links.count(r, 'teams', 'ops'), [{ count: 1, one: 'libro', many: 'libros' }], 'the cleans link does not block');
  assert.deepEqual(await links.count(r, 'teams', 'ops', new Set(['book-1.json'])), []);
  assert.deepEqual((await links.files(r, [{ kind: 'teams', id: 'ops' }, { kind: 'teams', id: 'other' }])).map(f => [f.name, f.of.id]), [['own-1.json', 'ops']]);
  const summary = { files: [] };
  await links.clean(r, 'teams', 'ops', summary);
  assert.deepEqual(Object.keys(r.files), ['book-1.json']);
});

test('merging renames what the memberships name', async () => {
  const links = new References();
  const r = repo({ ...DATA, entries: [...DATA.entries, { id: 'ops2', roles: ['team'], name: 'Ops' }] });
  const summary = { files: [] };
  await links.rename(r, 'teams', 'ops2', 'ops', summary);
  assert.deepEqual(r.data.memberships.map(m => m.memberOf), ['ops2', 'ops2']);
  assert.equal(summary.memberships, 2);
});

/** What an event of events says about an entry: a link with `urn:pim:contacts:` before the id, in a property whose name has a dot */
const urn = id => ({ '@type': 'Link', href: `urn:pim:contacts:${id}`, rel: 'describedby', contentType: 'application/jscontact+json' });
const EVENT_HOME = { target: 'teams', file: /^book-.+\.json$/, path: ['rows', '*', 'calendar.homeTeam', 'href'], prefix: 'urn:pim:contacts:', one: 'partido', many: 'partidos', summary: 'books' };
const EVENT_OTHERS = { ...EVENT_HOME, path: ['rows', '*', 'calendar.competitor', '*', 'href'], unique: true };

test('a line can name a property with a dot in a path given as steps, and the id comes after a prefix', async () => {
  const links = new References([EVENT_HOME, EVENT_OTHERS]);
  const books = { 'book-1.json': { rows: [
    { id: 'e1', 'calendar.homeTeam': urn('ops'), 'calendar.competitor': [urn('ana'), urn('ops')] },
    { id: 'e2', 'calendar.homeTeam': urn('other'), 'calendar.competitor': [{ ...urn('ops'), outcome: '1st' }, { ...urn('ops2'), extra: 1 }] },
    { id: 'e3', 'calendar.homeTeam': { href: 'ops' } }
  ] } };
  const r = repo({ ...DATA, entries: [...DATA.entries, { id: 'ops2', roles: ['team'], name: 'Ops' }] }, books);
  assert.deepEqual(await links.count(r, 'teams', 'ops'), [{ count: 3, one: 'partido', many: 'partidos' }], 'a value without the prefix is not an id of this line');

  const summary = { files: [] };
  await links.rename(r, 'teams', 'ops2', 'ops', summary);
  const rows = r.files['book-1.json'].rows;
  assert.equal(rows[0]['calendar.homeTeam'].href, 'urn:pim:contacts:ops2');
  assert.deepEqual(rows[0]['calendar.competitor'].map(link => link.href), ['urn:pim:contacts:ana', 'urn:pim:contacts:ops2']);
  assert.deepEqual(rows[1]['calendar.competitor'], [{ ...urn('ops2'), outcome: '1st', extra: 1 }], 'two that become one are joined, the one that was there ruling');
  assert.equal(rows[2]['calendar.homeTeam'].href, 'ops', 'what is not an id of the line is left alone');
  assert.equal(summary.books, 3);
});

test('what is loose is found and cleaned by the id without the prefix', async () => {
  const links = new References([{ ...EVENT_HOME, cleans: true, loose: 'remove' }]);
  const r = repo(DATA, { 'book-1.json': { rows: [{ 'calendar.homeTeam': urn('ops') }, { 'calendar.homeTeam': urn('gone') }] } });
  assert.deepEqual((await links.check(r)).map(loose => [loose.id, loose.source]), [['gone', 'book-1.json']]);
  assert.deepEqual(await links.repair(r), { fixed: 1, left: [] });
  assert.deepEqual(r.files['book-1.json'].rows.map(row => row['calendar.homeTeam'].href), ['urn:pim:contacts:ops', undefined]);
  const summary = { files: [] };
  await links.clean(r, 'teams', 'ops', summary);
  assert.equal(r.files['book-1.json'].rows[0]['calendar.homeTeam'].href, undefined);
});
