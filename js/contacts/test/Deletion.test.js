import test from 'node:test';
import assert from 'node:assert/strict';
import { MasterEditor } from '../MasterEditor.js';
import { References } from '../References.js';
import { DeletionPolicy } from '../DeletionPolicy.js';
import { OrganizationsEntry } from '../OrganizationsEntry.js';
import { MasterStore } from '../MasterStore.js';

/** A repository with the entries and the memberships as plain lists */
const repo = data => {
  const self = {
    data: structuredClone(data),
    storeOf: kind => MasterStore.of(self, kind),
    getMaster: async kind => structuredClone(OrganizationsEntry.rolesOf(kind) ? OrganizationsEntry.ofKind(self.data.entries, kind) : self.data[kind] ?? []),
    updateMaster: async (kind, change) => {
      const list = await change(await self.getMaster(kind));
      if (!list) return;
      if (OrganizationsEntry.rolesOf(kind)) self.data.entries = OrganizationsEntry.withKind(self.data.entries, kind, list);
      else self.data[kind] = structuredClone(list);
    },
    updateFile: async () => {},
    read: async () => null,
    names: async () => []
  };
  return self;
};

const entry = (id, role, extra = {}) => ({ id, roles: [role], name: id, ...extra });
const row = (member, memberOf, roleName) => ({ id: `${member}-${memberOf}`, member, memberOf, ...(roleName && { roleName }) });
const PINNED = [{ type: OrganizationsEntry.PINNED, value: true }];
const editor = (data, policy, kind = 'organizations') => {
  const r = repo(data);
  const e = new MasterEditor(r, kind);
  e.links = new References(undefined, { policy });
  return { r, e, ids: () => r.data.entries.map(x => x.id).sort(), rows: () => r.data.memberships.map(m => m.id).sort() };
};

/** An organization with two teams, one with two people, one of them also in the other team */
const COMPANY = {
  entries: [entry('o', 'organization'), entry('t1', 'team'), entry('t2', 'team'), entry('p1', 'person'), entry('p2', 'person')],
  memberships: [row('t1', 'o'), row('t2', 'o'), row('p1', 't1'), row('p2', 't1'), row('p2', 't2')]
};
const CASCADE = [{ from: 'organizations', to: 'teams', contents: 'cascade' }, { from: 'teams', to: 'persons', contents: 'cascade' }];

test('contents block: it is refused while it has anything inside, and nothing is touched', async () => {
  const { e, ids, rows } = editor(COMPANY, { default: { contents: 'block' } }, 'teams');
  await assert.rejects(e.remove('t1'), /No se puede borrar: 2 pertenencias/);
  assert.equal(ids().length, 5);
  assert.equal(rows().length, 5);
  assert.deepEqual((await e.plan('t1')).blocked.map(b => [b.reason, b.count]), [['contents', 2]]);
  const person = editor(COMPANY, { default: { contents: 'block' } }, 'persons');
  await person.e.remove('p1');
  assert.deepEqual(person.ids(), ['o', 'p2', 't1', 't2'], 'a person has nothing inside');
});

test('contents detach: the entry and its relations go, what was inside stays even with nothing else', async () => {
  const { e, ids, rows } = editor(COMPANY, { default: { contents: 'detach' } }, 'teams');
  const plan = await e.plan('t1');
  assert.deepEqual(plan.goes.map(g => g.id), ['t1']);
  assert.deepEqual(plan.detached.map(d => [d.id, d.why]).sort(), [['p1', 'detach'], ['p2', 'detach']]);
  assert.equal(plan.relations, 3, 'its club and its two people');
  const summary = await e.remove('t1');
  assert.deepEqual(ids(), ['o', 'p1', 'p2', 't2']);
  assert.deepEqual(rows(), ['p2-t2', 't2-o']);
  assert.equal(summary.memberships, 3);
});

test('contents cascade: it takes what was only inside it, and so on down, three levels', async () => {
  const data = {
    entries: [entry('o', 'organization'), entry('t', 'team'), entry('p', 'person'), entry('s', 'site'), entry('other', 'person')],
    memberships: [row('t', 'o'), row('p', 't'), row('s', 'p'), row('other', 'o')]
  };
  const policy = { except: [...CASCADE, { from: 'persons', to: 'sites', contents: 'cascade' }] };
  const { e, ids, rows } = editor(data, policy);
  const plan = await e.plan('o');
  assert.deepEqual(plan.goes.map(g => [g.id, g.depth]), [['s', 3], ['p', 2], ['t', 1], ['o', 0]], 'the deepest first, the entry last');
  assert.deepEqual(plan.detached.map(d => d.id), ['other'], 'a person not cascaded is only let go');
  await e.remove('o');
  assert.deepEqual(ids(), ['other']);
  assert.deepEqual(rows(), []);
});

test('cascade: a person also in another team that stays is only let go', async () => {
  const { e, ids, rows } = editor(COMPANY, { except: CASCADE }, 'organizations');
  // the organization takes both teams; p2 is in both, both go; make t2 stay by deleting only t1
  const t1 = editor(COMPANY, { except: CASCADE }, 'teams');
  await t1.e.remove('t1');
  assert.deepEqual(t1.ids(), ['o', 'p2', 't2'], 'p1 was only in t1 and goes; p2 is in t2, which stays');
  assert.deepEqual(t1.rows(), ['p2-t2', 't2-o']);
  const plan = await e.plan('o');
  assert.deepEqual(plan.goes.map(g => g.id).sort(), ['o', 'p1', 'p2', 't1', 't2'], 'with both teams going, nobody is left outside');
});

test('cascade: a relation whose rule only detaches does not keep an entry alive', async () => {
  // t1 belongs to its club by a detach relation (the default): the club does not keep it when its group goes
  const data = { entries: [entry('g', 'organization'), entry('club', 'organization'), entry('t', 'team')], memberships: [row('t', 'g'), row('t', 'club')] };
  const { e, ids } = editor(data, { except: [{ from: 'organizations', to: 'teams', role: 'plays', contents: 'cascade' }] });
  await e.save('g', {});
  const plain = editor({ ...data, memberships: [row('t', 'g', 'plays'), row('t', 'club')] }, { except: [{ from: 'organizations', to: 'teams', role: 'plays', contents: 'cascade' }] });
  await plain.e.remove('g');
  assert.deepEqual(plain.ids(), ['club'], 'the team went with the group; its club row is detach');
  assert.equal(ids().length, 3);
});

test('cascade: a cycle ends, and what is only in the cycle goes', async () => {
  const data = {
    entries: [entry('o', 'organization'), entry('a', 'team'), entry('b', 'team'), entry('c', 'team')],
    memberships: [row('a', 'o'), row('b', 'a'), row('a', 'b'), row('c', 'b'), row('b', 'c')]
  };
  const { e, ids } = editor(data, { except: [{ from: 'organizations', to: 'teams', contents: 'cascade' }, { from: 'teams', to: 'teams', contents: 'cascade' }] });
  const plan = await e.plan('o');
  assert.deepEqual(plan.goes.map(g => g.id).sort(), ['a', 'b', 'c', 'o']);
  await e.remove('o');
  assert.deepEqual(ids(), []);
  // a cycle that also hangs from something that stays is kept whole
  const kept = editor({ ...data, entries: [...data.entries, entry('other', 'organization')], memberships: [...data.memberships, row('c', 'other')] },
    { except: [{ from: 'organizations', to: 'teams', contents: 'cascade' }, { from: 'teams', to: 'teams', contents: 'cascade' }] });
  await kept.e.remove('o');
  assert.deepEqual(kept.ids(), ['a', 'b', 'c', 'other'], 'c hangs from other, b from c and a from b: the whole cycle stays');
});

test('contents ask: what would go is left to the decision, and what is not decided stays', async () => {
  const policy = { except: [{ from: 'organizations', to: 'teams', contents: 'ask' }, { from: 'teams', to: 'persons', contents: 'cascade' }] };
  const { e, ids } = editor(COMPANY, policy);
  const plan = await e.plan('o');
  assert.deepEqual(plan.goes.map(g => g.id), ['o']);
  assert.deepEqual(plan.pending.map(p => [p.id, p.why, p.from]).sort(), [['t1', 'ask', 'o'], ['t2', 'ask', 'o']]);

  const some = await e.plan('o', { t1: true });
  assert.deepEqual(some.goes.map(g => g.id).sort(), ['o', 'p1', 't1'], 't1 goes with p1, which was only in it; p2 is in t2, which is still pending');
  assert.deepEqual(some.pending.map(p => p.id), ['t2']);

  await e.remove('o', { t1: true, t2: false });
  assert.deepEqual(ids(), ['p2', 't2']);
});

test('pinned survives: a pinned entry is not taken, only let go', async () => {
  const data = { ...COMPANY, entries: COMPANY.entries.map(x => x.id === 't1' ? { ...x, additionalProperty: PINNED } : x) };
  const { e, ids } = editor(data, { default: { pinned: 'survives' }, except: CASCADE });
  const plan = await e.plan('o');
  assert.ok(plan.detached.some(d => d.id === 't1' && d.why === 'pinned'));
  await e.remove('o');
  assert.deepEqual(ids(), ['p1', 'p2', 't1'], 't1 stays with what only hung from it');
});

test('pinned blocks: it prevents deleting what is above it', async () => {
  const data = { ...COMPANY, entries: COMPANY.entries.map(x => x.id === 'p1' ? { ...x, additionalProperty: PINNED } : x) };
  const { e, ids } = editor(data, { default: { pinned: 'blocks' }, except: CASCADE });
  await assert.rejects(e.remove('o'), /No se puede borrar: 1 entrada con chincheta/);
  assert.equal(ids().length, 5);
  const unrelated = editor(data, { default: { pinned: 'blocks' }, except: CASCADE }, 'persons');
  await unrelated.e.remove('p2');
  assert.equal(unrelated.ids().length, 4, 'a pinned entry only blocks what would take it, not what is unrelated');
});

test('pinned ask: it is asked about even when the rest goes together', async () => {
  const data = { ...COMPANY, entries: COMPANY.entries.map(x => x.id === 'p1' ? { ...x, additionalProperty: PINNED } : x) };
  const { e, ids } = editor(data, { default: { pinned: 'ask' }, except: CASCADE });
  const plan = await e.plan('o');
  assert.deepEqual(plan.pending.map(p => [p.id, p.why]), [['p1', 'pinned']]);
  assert.deepEqual(plan.goes.map(g => g.id).sort(), ['o', 'p2', 't1', 't2']);
  await e.remove('o', { p1: true });
  assert.deepEqual(ids(), []);
});

test('pinned ignored: the pin does not count', async () => {
  const data = { ...COMPANY, entries: COMPANY.entries.map(x => x.id === 't1' ? { ...x, additionalProperty: PINNED } : x) };
  const { e, ids } = editor(data, { default: { pinned: 'ignored' }, except: CASCADE });
  await e.remove('o');
  assert.deepEqual(ids(), []);
});

test('pinnedSelf: protect refuses deleting a pinned entry directly; allow does not', async () => {
  const data = { ...COMPANY, entries: COMPANY.entries.map(x => x.id === 't1' ? { ...x, additionalProperty: PINNED } : x) };
  const protectedOne = editor(data, { default: { pinnedSelf: 'protect' } }, 'teams');
  await assert.rejects(protectedOne.e.remove('t1'), /entrada con chincheta \(quitala antes\)/);
  await protectedOne.e.save('t1', { pinned: false });
  await protectedOne.e.remove('t1');
  assert.ok(!protectedOne.ids().includes('t1'));
  const allowed = editor(data, { default: { pinnedSelf: 'allow' } }, 'teams');
  await allowed.e.remove('t1');
  assert.ok(!allowed.ids().includes('t1'));
});

test('keep: what the application keeps is treated as the policy says', async () => {
  const keep = x => x.id === 't2';
  for (const [kept, expected] of [['survives', ['t2', 'p2']], ['ask', ['t2', 'p2']]]) {
    const { e, ids } = editor(COMPANY, { default: { kept }, except: [{ from: 'organizations', to: 'teams', contents: 'cascade', keep }, { from: 'teams', to: 'persons', contents: 'cascade' }] });
    const plan = await e.plan('o');
    assert.deepEqual(plan.pending.map(p => [p.id, p.why]), kept === 'ask' ? [['t2', 'kept']] : []);
    await e.remove('o');
    assert.deepEqual(ids().filter(id => expected.includes(id)).sort(), [...expected].sort());
    assert.ok(!ids().includes('t1') && !ids().includes('p1'));
  }
  const blocks = editor(COMPANY, { default: { kept: 'blocks' }, except: [{ from: 'organizations', to: 'teams', contents: 'cascade', keep }] });
  await assert.rejects(blocks.e.remove('o'), /1 entrada que se queda/);
});

test('except: the first that fits wins, by from, to and role, over the default', async () => {
  const data = { entries: [entry('g', 'organization'), entry('t', 'team'), entry('u', 'team'), entry('p', 'person')], memberships: [row('t', 'g', 'plays'), row('u', 'g', 'staff'), row('p', 'g', 'plays')] };
  const policy = { default: { contents: 'detach' }, except: [
    { from: 'organizations', to: ['teams'], role: 'plays', contents: 'cascade' }, { from: 'organizations', contents: 'block' }] };
  const { e } = editor(data, policy);
  const plan = await e.plan('g');
  assert.deepEqual(plan.goes.map(g => g.id).sort(), ['g', 't'], 'only a team that plays: not the person, not the staff');
  assert.deepEqual(plan.blocked.map(b => [b.reason, b.count]), [['contents', 2]], 'the rest blocks by the second rule');
});

test('within block: an entry placed in something is not deleted while it is, but its container can go', async () => {
  const data = { entries: [entry('t', 'team'), entry('s', 'site')], memberships: [row('s', 't')] };
  const policy = { default: { contents: 'detach' }, except: [{ to: 'sites', within: 'block' }] };
  const site = editor(data, policy, 'sites');
  await assert.rejects(site.e.remove('s'), /No se puede borrar: 1 pertenencia/);
  const team = editor(data, policy, 'teams');
  await team.e.remove('t');
  assert.deepEqual(team.ids(), ['s']);
});

test('confirm: the plan says whether to confirm once or one by one', async () => {
  assert.equal((await editor(COMPANY, { except: CASCADE }).e.plan('o')).confirm, 'once');
  assert.equal((await editor(COMPANY, { default: { confirm: 'each' } }).e.plan('o')).confirm, 'each');
  assert.equal((await editor(COMPANY, { except: [{ from: 'organizations', to: 'teams', contents: 'cascade', confirm: 'each' }] }).e.plan('o')).confirm, 'each');
});

test('carried counts what goes by the labels of the policy, and the plan reports the files and relations', async () => {
  const labels = { teams: { one: 'equipo', many: 'equipos' }, persons: { one: 'persona', many: 'personas' } };
  const { e } = editor(COMPANY, { except: CASCADE, labels });
  assert.deepEqual(await e.carried('o'), [{ count: 2, one: 'equipo', many: 'equipos' }, { count: 2, one: 'persona', many: 'personas' }]);
  assert.equal((await e.plan('o')).relations, 5);
});

test('a policy with an unknown value or a pinnedSelf in an exception is refused', () => {
  assert.throws(() => new DeletionPolicy({ default: { contents: 'burn' } }), /contents/);
  assert.throws(() => new DeletionPolicy({ except: [{ pinnedSelf: 'protect' }] }), /pinnedSelf/);
  assert.throws(() => new DeletionPolicy({ default: { keep: 'x' } }), /keep/);
  assert.equal(new DeletionPolicy().default.contents, 'detach');
});
