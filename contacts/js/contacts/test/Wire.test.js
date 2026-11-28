// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCases } from './cases.js';
import { ListStore } from '../ListStore.js';
import { StoreError } from 'pimpinela-core/StoreError.js';
import { StoreWrite } from 'pimpinela-core/StoreWrite.js';
import { Wire } from '../Wire.js';
import { WireStore } from '../WireStore.js';
import { Membership } from '../Membership.js';
import { ENTRY_CONDITIONS, MEMBERSHIP_CONDITIONS, ENTRY_SORTS, MEMBERSHIP_SORTS } from '../Conditions.js';
import { Compliance } from 'pimpinela-core/compliance/Compliance.js';

/** @type {Compliance.Cases} */
const DATA = loadCases();
for (const role of DATA.looseRoles) Membership.addLooseRole(role);
const CAPABILITY = 'urn:example:rosetta';
const CONDITIONS = { entries: ENTRY_CONDITIONS, memberships: MEMBERSHIP_CONDITIONS };
const SORTS = { entries: ENTRY_SORTS, memberships: MEMBERSHIP_SORTS };

const listStore = (items, conditions) => new ListStore({ list: ListStore.memory(items), conditions: CONDITIONS[conditions], sorts: SORTS[conditions] });

/** A client over the wire, to a server in this same process that serves one store as `entries` */
const wired = (items = [], guard) => {
  const server = listStore(items, 'entries');
  return { server, client: new WireStore({ send: Wire.local({ entries: server }, [CAPABILITY], guard), kind: 'entries', capability: CAPABILITY }) };
};

// the same cases as the stores that are here, through the wire: the request and the answer go through json
for (const testCase of DATA.cases) {
  test(`WireStore: ${testCase.name}`, () => Compliance.runCase(testCase, ({ items, conditions }) => {
    const store = listStore(items, conditions);
    return new WireStore({ send: Wire.local({ [conditions]: store }, [CAPABILITY]), kind: conditions, capability: CAPABILITY });
  }, DATA.datasets));
}

test('each verb is a one-call request with the capability and the arguments as they come', async () => {
  const seen = [];
  const store = new WireStore({ kind: 'entries', capability: CAPABILITY, send: async request => { seen.push(request); return { methodResponses: [['entries/changes', { oldState: 'a', newState: 'a', hasMoreChanges: false, created: [], updated: [], destroyed: [] }, '0']] }; } });
  await store.changes({ sinceState: 'a', maxChanges: 5 });
  assert.deepEqual(seen, [{ using: [CAPABILITY], methodCalls: [['entries/changes', { sinceState: 'a', maxChanges: 5 }, '0']] }]);
});

test('an error of the call is thrown as the stores here throw it: a StoreError with its type', async () => {
  const { client } = wired([{ id: 'a', roles: ['person'] }]);
  const failure = await client.query({ filter: { nothing: 1 } }).catch(error => error);
  assert.ok(failure instanceof StoreError);
  assert.equal(failure.type, 'unsupportedFilter');
  assert.equal(await listStore([], 'entries').query({ filter: { nothing: 1 } }).catch(error => error.type), failure.type);
});

test('an error of one object of a set is not thrown: it comes back in notUpdated', async () => {
  const { client } = wired([{ id: 'a', roles: ['person'] }]);
  const result = await client.set({ update: { zz: { name: 'x' } } });
  assert.deepEqual(result.notUpdated, { zz: { type: 'notFound' } });
});

test('a veto of the application comes as forbidden, and the rest of the calls would go on', async () => {
  const { client } = wired([], (kind, verb, args) => { if (verb === 'set') throw new StoreError('forbidden'); return args; });
  assert.equal(await client.set({ create: { k: { name: 'x' } } }).catch(error => error.type), 'forbidden');
  assert.deepEqual((await client.get()).list, []);
});

test('StoreWrite.change over the wire retries on stateMismatch, as it does over a list', async () => {
  const { server, client } = wired([{ id: 'a', name: 'Ana' }]);
  let first = true;
  await StoreWrite.change(client, async list => {
    if (first) { first = false; await server.set({ create: { x: { id: 'b', name: 'Bea' } } }); }
    return list.map(item => ({ ...item, seen: true }));
  });
  assert.deepEqual((await client.get()).list, [{ id: 'a', name: 'Ana', seen: true }, { id: 'b', name: 'Bea', seen: true }]);
});

test('Wire.handle: calls in order, each with its call id; a failing one does not stop the next', async () => {
  const store = listStore([{ id: 'a', roles: ['person'] }], 'entries');
  const answer = await Wire.handle({ using: [CAPABILITY], methodCalls: [
    ['entries/query', { filter: { nothing: 1 } }, 'c1'], ['entries/get', { ids: ['a'], accountId: 'x' }, 'c2'], ['entries/nothing', {}, 'c3'], ['other/get', {}, 'c4'],
    ['entries/get/more', {}, 'c5'], ['entries/get', [], 'c6'], 'bad', ['entries/get', {}, 7]
  ] }, { entries: store }, [CAPABILITY]);
  assert.deepEqual(answer.methodResponses.map(([name, , id]) => [name, id]), [
    ['error', 'c1'], ['entries/get', 'c2'], ['error', 'c3'], ['error', 'c4'], ['error', 'c5'], ['error', 'c6'], ['error', ''], ['error', '']]);
  assert.deepEqual(answer.methodResponses.filter(([name]) => name === 'error').map(([, result]) => result.type),
    ['unsupportedFilter', 'unknownMethod', 'unknownMethod', 'unknownMethod', 'invalidArguments', 'invalidArguments', 'invalidArguments']);
  assert.deepEqual(answer.methodResponses[1][1].list, [{ id: 'a', roles: ['person'] }]);
});

test('Wire.handle: a request that is not one fails whole, with the type of JMAP', async () => {
  const types = async request => Wire.handle(request, {}, [CAPABILITY]).then(() => null, error => [error.type, Wire.problemDetails(error).status]);
  assert.deepEqual(await types('x'), [Wire.NOT_REQUEST, 400]);
  assert.deepEqual(await types({ using: [], methodCalls: [] }), [Wire.NOT_REQUEST, 400]);
  assert.deepEqual(await types({ using: [CAPABILITY], methodCalls: 3 }), [Wire.NOT_REQUEST, 400]);
  assert.deepEqual(await types({ using: ['urn:other'], methodCalls: [] }), [Wire.UNKNOWN_CAPABILITY, 400]);
  assert.deepEqual(Wire.problemDetails(new Wire.RequestError(Wire.UNKNOWN_CAPABILITY, 'not accepted: urn:other')), { type: Wire.UNKNOWN_CAPABILITY, status: 400, detail: 'not accepted: urn:other' });
});

test('the http send posts json with the credentials of the page and the headers it is given', async () => {
  const calls = [];
  const fetch = async (url, init) => { calls.push([url, init]); return new Response(JSON.stringify({ methodResponses: [] }), { status: 200 }); };
  const send = WireStore.http('/api/rosetta', { fetch, headers: { 'X-Token': 't' } });
  const request = { using: [CAPABILITY], methodCalls: [] };
  assert.deepEqual(await send(request), { methodResponses: [] });
  assert.equal(calls[0][0], '/api/rosetta');
  assert.deepEqual([calls[0][1].method, calls[0][1].credentials, calls[0][1].body], ['POST', 'same-origin', JSON.stringify(request)]);
  assert.equal(calls[0][1].headers['Content-Type'], 'application/json');
  assert.equal(calls[0][1].headers['X-Token'], 't');
});

test('the http send turns a 400 into a StoreError of the type of its problem details, and any other failure into an Error with only the status', async () => {
  const answering = (status, body) => WireStore.http('/x', { fetch: async () => new Response(body, { status }) })({ using: [CAPABILITY], methodCalls: [] }).catch(error => error);
  const problem = await answering(400, JSON.stringify({ type: Wire.UNKNOWN_CAPABILITY, status: 400, detail: 'not accepted: urn:other' }));
  assert.ok(problem instanceof StoreError);
  assert.equal(problem.type, Wire.UNKNOWN_CAPABILITY);
  assert.equal((await answering(400, 'not json')).type, 'invalidArguments');
  for (const status of [401, 403, 500]) {
    const failure = await answering(status, 'secret body');
    assert.ok(!(failure instanceof StoreError));
    assert.equal(failure.message, `El servidor contesta ${status}`);
  }
});
