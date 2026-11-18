// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { EntryEditor } from '../EntryEditor.js';
import { MasterStore } from '../MasterStore.js';
import { OrganizationsEntry } from '../OrganizationsEntry.js';
import { References } from '../References.js';
import { Sources } from '../Sources.js';
import { StoreWrite } from '../StoreWrite.js';
import { StoreError } from '../StoreError.js';
import { Wire } from '../Wire.js';
import { WireStore } from '../WireStore.js';
import { JSContact } from '../JSContact.js';

// El ejemplo trabajado de `spec/EXAMPLE.md`. Los datos son `spec/example/data.json`; lo que contesta cada paso, `spec/example/answers.json`, y el
// documento enseña esos mismos json (cada bloque lleva encima un comentario `<!-- json: camino -->` con su sitio en `{data, answers}`), asi que
// documento, datos y codigo no se pueden separar sin que esto falle. Para rehacer `answers.json` despues de un cambio de verdad: EXAMPLE_WRITE=1

const DIR = new URL('../../../spec/example/', import.meta.url);
const read = (/** @type {string} */ name) => readFileSync(new URL(name, DIR), 'utf8');
const DATA = JSON.parse(read('data.json'));
const CAPABILITY = 'urn:example:rosetta';
const VENDOR = 'acme.example';

/** Los estados son cadenas opacas: en el documento salen como `<state-1>`, `<state-2>`... por orden de aparicion, y la misma cadena es el mismo marcador */
class States {
  static KEYS = ['state', 'queryState', 'oldState', 'newState', 'ifInState', 'sinceState'];

  /** @type {Map<string, string>} */
  #names = new Map();

  /** @param {string} state */
  #name(state) {
    if (!this.#names.has(state)) this.#names.set(state, `<state-${this.#names.size + 1}>`);
    return /** @type {string} */ (this.#names.get(state));
  }

  /** @param {any} value @returns {any} Una copia en json con los estados cambiados por su marcador */
  normalize(value) {
    if (value === undefined) return undefined;
    const walk = (/** @type {any} */ node) => {
      if (Array.isArray(node)) return node.map(walk);
      if (node && typeof node === 'object') {
        return Object.fromEntries(Object.entries(node).map(([key, item]) => [key, States.KEYS.includes(key) && typeof item === 'string' ? this.#name(item) : walk(item)]));
      }
      return node;
    };
    return walk(JSON.parse(JSON.stringify(value)));
  }
}

/** Un repositorio con las entradas y las pertenencias como listas, de lo que hay en `data.json` (el mismo que usan las pruebas de borrado) */
const repoOf = (/** @type {any} */ data) => {
  const self = {
    data: structuredClone(data),
    storeOf: (/** @type {string} */ kind) => MasterStore.of(self, kind),
    getMaster: async (/** @type {string} */ kind) => structuredClone(OrganizationsEntry.rolesOf(kind) ? OrganizationsEntry.ofKind(self.data.entries, kind) : self.data[kind] ?? []),
    updateMaster: async (/** @type {string} */ kind, /** @type {Function} */ change) => {
      const list = await change(await self.getMaster(kind));
      if (!list) return;
      if (OrganizationsEntry.rolesOf(kind)) self.data.entries = OrganizationsEntry.withKind(self.data.entries, kind, list);
      else self.data[kind] = structuredClone(list);
    },
    saveMaster: async () => {},
    updateFile: async () => {},
    read: async () => null,
    names: async () => []
  };
  return self;
};

/** Lo que queda en el repositorio, por ids */
const idsOf = (/** @type {any} */ repo) => ({ entries: repo.data.entries.map((/** @type {any} */ e) => e.id).sort(), memberships: repo.data.memberships.map((/** @type {any} */ m) => m.id).sort() });

/** @returns {Promise<Record<string, any>>} Todo el ejemplo, paso a paso, con lo que de verdad contesta el codigo */
async function walk() {
  const states = new States();
  const repo = repoOf(DATA);
  const entries = repo.storeOf('entries');
  const memberships = repo.storeOf('memberships');
  /** @type {Record<string, any>} */
  const answers = {};

  /** Una llamada: sus argumentos y lo que contesta, o el `type` del error si la llamada entera falla */
  const call = async (/** @type {Function} */ run, /** @type {any} */ args) => {
    try {
      const answer = await run(args);
      return { args: states.normalize(args), answer: states.normalize(answer) };
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      return { args: states.normalize(args), error: error.type };
    }
  };

  // 3. Sources: lo que Odoo ya dijo, y un sincronizador que encuentra a Ana tambien en CardDAV y lo suma
  const persons = new EntryEditor(repo, 'persons');
  const found = { source: { provider: 'carddav', ref: '/books/main/ana.vcf', name: 'Ana Vega' } };
  answers.sources = {
    args: found,
    answer: await persons.save('ana', found),
    refs: Sources.refsOf(repo.data.entries.find((/** @type {any} */ e) => e.id === 'ana'))
  };

  // 4. Preguntas
  answers.memberDeep = {
    query: await call((/** @type {any} */ a) => memberships.query(a), { filter: { memberDeep: 'ana' } })
  };
  answers.memberDeep.get = await call((/** @type {any} */ a) => memberships.get(a), { ids: answers.memberDeep.query.answer.ids, properties: ['member', 'memberOf'] });

  answers.source = { query: await call((/** @type {any} */ a) => entries.query(a), { filter: { source: { provider: 'odoo', ref: '373' } } }) };
  answers.source.get = await call((/** @type {any} */ a) => entries.get(a), { ids: answers.source.query.answer.ids, properties: ['name', 'familyName', 'sources'] });

  answers.near = {
    close: await call((/** @type {any} */ a) => entries.query(a), { filter: { near: { lat: 10.0003, lon: 20.0, meters: 500 } } }),
    far: await call((/** @type {any} */ a) => entries.query(a), { filter: { near: { lat: 10.05, lon: 20.0, meters: 500 } } })
  };

  answers.roleName = {
    query: await call((/** @type {any} */ a) => memberships.query(a), { filter: { operator: 'AND', conditions: [{ memberOf: 'sales' }, { roleName: 'manager' }] } })
  };
  answers.roleName.get = await call((/** @type {any} */ a) => memberships.get(a), { ids: answers.roleName.query.answer.ids, properties: ['member', 'roleName'] });

  // 5. Escribir: con el estado que se leyo, y con un estado que ya no es el de la lista
  const read = await entries.get({ ids: ['ana'] });
  const before = read.state;
  answers.write = {
    set: await call((/** @type {any} */ a) => entries.set(a), { ifInState: before, update: { ana: { 'telephone/0/value': '+1 555 0102' } } }),
    stale: await call((/** @type {any} */ a) => entries.set(a), { ifInState: before, update: { ana: { 'telephone/0/value': '+1 555 0199' } } })
  };

  // Alguien escribe entre la lectura de `StoreWrite.change` y su escritura: se ve cada llamada al almacen, y el cambio se hace sobre la lista nueva
  /** @type {any[]} */
  const log = [];
  let rival = false;
  const traced = {
    get: async (/** @type {any} */ a) => {
      const result = await entries.get(a);
      log.push(states.normalize({ writer: 'A', call: 'get', state: result.state }));
      return result;
    },
    set: async (/** @type {any} */ a) => {
      if (!rival) {
        rival = true;
        const other = { update: { ana: { 'email/0/value': 'ana@acme.example' } } };
        const done = await repo.storeOf('entries').set(other);
        log.push(states.normalize({ writer: 'B', call: 'set', update: other.update, newState: done.newState }));
      }
      const entry = { writer: 'A', call: 'set', ifInState: a.ifInState, update: a.update };
      try {
        const done = await entries.set(a);
        log.push(states.normalize({ ...entry, newState: done.newState }));
        return done;
      } catch (error) {
        if (!(error instanceof StoreError)) throw error;
        log.push(states.normalize({ ...entry, error: error.type }));
        throw error;
      }
    }
  };
  let runs = 0;
  await StoreWrite.change(traced, list => {
    runs++;
    return list.map(entry => entry.id === 'ana' ? { ...entry, url: [{ value: 'https://acme.example/people/ana', type: 'work' }] } : entry);
  });
  answers.write.retry = { runs, log, ana: await call((/** @type {any} */ a) => entries.get(a), { ids: ['ana'], properties: ['telephone', 'email', 'url'] }) };

  // 7. El mismo trabajo por el cable: la llamada que manda `WireStore` y lo que contesta `Wire.handle`, tal como pasan por la red (json)
  /** @type {any[]} */
  const traffic = [];
  const server = Wire.local({ entries, memberships }, [CAPABILITY]);
  const client = new WireStore({
    kind: 'entries', capability: CAPABILITY,
    send: async request => {
      const response = await server(request);
      traffic.push({ request: states.normalize(request), response: states.normalize(response) });
      return response;
    }
  });
  await client.query({ filter: { source: { provider: 'odoo', ref: '373' } } });
  const stale = await client.set({ ifInState: before, update: { ana: { 'telephone/0/value': '+1 555 0199' } } }).catch(error => error);
  assert.ok(stale instanceof StoreError);
  answers.wire = { query: traffic[0], stale: traffic[1] };

  // 8. Su ficha de JSContact
  const ana = (await entries.get({ ids: ['ana'] })).list[0];
  const depot = (await entries.get({ ids: ['north-depot'] })).list[0];
  const card = new JSContact({ vendor: VENDOR });
  answers.card = { ana: card.card(ana), northDepot: card.card(depot) };

  // 6. Borrar Sales con dos politicas, cada una sobre los datos de partida
  const detachRepo = repoOf(DATA);
  const detach = { default: { contents: 'detach' } };
  const detaching = new EntryEditor(detachRepo, 'teams', { links: new References(undefined, { policy: detach }) });
  answers.delete = { detach: { policy: detach, plan: await detaching.plan('sales') } };
  answers.delete.detach.summary = await detaching.remove('sales');
  answers.delete.detach.left = idsOf(detachRepo);

  const cascadeRepo = repoOf(DATA);
  const cascade = { except: [{ from: 'teams', to: 'persons', contents: 'cascade' }] };
  const cascading = new EntryEditor(cascadeRepo, 'teams', { links: new References(undefined, { policy: cascade }) });
  answers.delete.cascade = { policy: cascade, planUnpinned: await cascading.plan('sales') };
  await new EntryEditor(cascadeRepo, 'persons').save('ana', { pinned: true });
  answers.delete.cascade.pinned = cascadeRepo.data.entries.find((/** @type {any} */ e) => e.id === 'ana').additionalProperty;
  answers.delete.cascade.plan = await cascading.plan('sales');
  answers.delete.cascade.summary = await cascading.remove('sales');
  answers.delete.cascade.left = idsOf(cascadeRepo);

  return JSON.parse(JSON.stringify(answers));
}

/** @type {Promise<Record<string, any>> | undefined} */
let walked;
const walkOnce = () => (walked ??= walk());

test('the walk-through gives the answers of spec/example/answers.json', async () => {
  const answers = await walkOnce();
  if (process.env.EXAMPLE_WRITE) writeFileSync(new URL('answers.json', DIR), `${JSON.stringify(answers, null, 2)}\n`);
  assert.deepEqual(answers, JSON.parse(read('answers.json')));
});

test('the story holds: who is where, who came from where, who is near', async () => {
  const a = await walkOnce();
  assert.deepEqual(a.memberDeep.query.answer.ids, ['m1', 'm2'], 'Ana in Sales, and Sales in Acme; North Depot is not above her');
  assert.deepEqual(a.memberDeep.get.answer.list.map((/** @type {any} */ m) => m.memberOf), ['sales', 'acme']);
  assert.deepEqual(a.sources.refs, { odoo: '373', carddav: '/books/main/ana.vcf' });
  assert.equal(a.sources.answer.sources.length, 2, 'one entry, two sources');
  assert.deepEqual(a.source.query.answer.ids, ['ana']);
  assert.deepEqual(a.near.close.answer.ids, ['north-depot']);
  assert.deepEqual(a.near.far.answer.ids, []);
  assert.deepEqual(a.roleName.get.answer.list, [{ id: 'm1', member: 'ana', roleName: 'manager' }]);
});

test('a stale state is refused, and StoreWrite.change reads again and applies its change to the new list', async () => {
  const { write } = await walkOnce();
  assert.equal(write.set.answer.oldState, '<state-2>');
  assert.equal(write.stale.error, 'stateMismatch');
  assert.equal(write.retry.runs, 2, 'the change ran on the list it first read and again on the new one');
  assert.deepEqual(write.retry.log.map((/** @type {any} */ l) => `${l.writer} ${l.call}${l.error ? ` ${l.error}` : ''}`), ['A get', 'B set', 'A set stateMismatch', 'A get', 'A set']);
  const [ana] = write.retry.ana.answer.list;
  assert.equal(ana.email[0].value, 'ana@acme.example', 'what the other writer did is not lost');
  assert.equal(ana.url[0].value, 'https://acme.example/people/ana');
  assert.equal(ana.telephone[0].value, '+1 555 0102');
});

test('deleting Sales: detach lets Ana go, cascade takes her unless she is pinned', async () => {
  const { delete: d } = await walkOnce();
  assert.deepEqual(d.detach.plan.goes.map((/** @type {any} */ g) => g.id), ['sales']);
  assert.equal(d.detach.plan.detached[0].why, 'detach');
  assert.deepEqual(d.detach.left, { entries: ['acme', 'ana', 'north-depot'], memberships: ['m3'] });
  assert.deepEqual(d.cascade.planUnpinned.goes.map((/** @type {any} */ g) => g.id), ['ana', 'sales']);
  assert.deepEqual(d.cascade.plan.goes.map((/** @type {any} */ g) => g.id), ['sales']);
  assert.equal(d.cascade.plan.detached[0].why, 'pinned');
  assert.deepEqual(d.cascade.left, { entries: ['acme', 'ana', 'north-depot'], memberships: ['m3'] });
  assert.deepEqual([d.detach.plan.pending, d.cascade.plan.pending], [[], []]);
});

test('the cards: the standard parts are standard, the rest has the vendor prefix, and the card comes back as the entry', async () => {
  const { card, write } = await walkOnce();
  assert.equal(card.ana.kind, 'individual');
  assert.ok(Object.keys(card.ana).some(key => key.startsWith(`${VENDOR}:`)));
  assert.deepEqual(card.northDepot[`${VENDOR}:roles`], ['organization', 'site']);
  const jscontact = new JSContact({ vendor: VENDOR });
  const entry = jscontact.entry(card.ana);
  assert.deepEqual(jscontact.card(entry), card.ana);
  assert.equal(entry.telephone[0].value, write.retry.ana.answer.list[0].telephone[0].value);
});

test('EXAMPLE.md shows exactly these json: every block is marked with where it comes from, and equals it', () => {
  const root = { data: DATA, answers: JSON.parse(read('answers.json')) };
  const markdown = readFileSync(new URL('../../../spec/EXAMPLE.md', import.meta.url), 'utf8');
  const blocks = [...markdown.matchAll(/<!-- json: ([\w.-]+) -->\n```json\n([\s\S]*?)\n```/g)];
  assert.equal(blocks.length, [...markdown.matchAll(/^```json$/gm)].length, 'every json block has its marker right above it');
  assert.ok(blocks.length > 20, 'the document has its json');
  for (const [, path, text] of blocks) {
    const shown = path.split('.').reduce((/** @type {any} */ node, step) => node?.[step], root);
    assert.notEqual(shown, undefined, `${path} exists`);
    assert.deepEqual(JSON.parse(text), shown, `the block of ${path}`);
  }
  assert.equal(JSON.stringify(DATA.entries.map((/** @type {any} */ e) => e.id)), '["acme","sales","ana","north-depot"]');
});
