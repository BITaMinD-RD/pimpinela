// @ts-check

import { StoreError } from './StoreError.js';

/**
 * The server side of Pimpinela's wire (`core/spec/WIRE.md`) over a dictionary of named stores: what `pimpinela_core/wire.py` does in Python. It is a pure
 * function over json already read, without HTTP or framework: each call of the request is answered in order with its result or its `error`, and a failure of one does not stop the
 * following ones. Without references to results, without `accountId`, without a session (the limits of `core/spec/WIRE.md`).
 *
 * The rules about who can touch what are not from here: they go in `guard`.
 */
export class Wire {
  /** The verbs that travel */
  static VERBS = ['get', 'query', 'set', 'changes'];

  /** The failures of the whole request (RFC 8620, 3.6.1) */
  static NOT_REQUEST = 'urn:ietf:params:jmap:error:notRequest';
  static UNKNOWN_CAPABILITY = 'urn:ietf:params:jmap:error:unknownCapability';

  /** A failure of the whole request: `type` is that of JMAP (`Wire.NOT_REQUEST`, `Wire.UNKNOWN_CAPABILITY`) */
  static RequestError = class RequestError extends Error {
    /** @param {string} type @param {string} [detail] */
    constructor(type, detail = '') {
      super(detail ? `${type}: ${detail}` : type);
      this.name = 'RequestError';
      this.type = type;
      this.detail = detail;
    }
  };

  /** Arguments that are not used: there are no accounts */
  static IGNORED = ['accountId'];

  /**
   * @param {any} request Ya leido
   * @param {Record<string, any>} stores Por tipo
   * @param {Iterable<string>} capabilities Those accepted in `using`
   * @param {(kind: string, verb: string, args: Record<string, any>) => Record<string, any> | Promise<Record<string, any>>} [guard] Called before each already understood call; it returns the (changed) arguments or throws `StoreError` to veto it
   * @returns {Promise<{methodResponses: [string, any, string][]}>}
   * @throws {Wire.RequestError} If the whole request is not valid: nothing is run
   */
  static async handle(request, stores, capabilities, guard = (_kind, _verb, args) => args) {
    Wire.#check(request, new Set(capabilities));
    const methodResponses = [];
    for (const call of request.methodCalls) methodResponses.push(await Wire.#answer(call, stores, guard));
    return { methodResponses };
  }

  /**
   * @param {Record<string, any>} stores
   * @param {Iterable<string>} capabilities
   * @param {Parameters<typeof Wire.handle>[3]} [guard]
   * @returns {import('./WireStore.js').WireStore.Send} A `WireStore` `send` that does not leave the process: the request and the response go through json, as over the network, and a
   *   failure of the whole request is thrown as `Wire.RequestError`. For testing a client without a server
   */
  static local(stores, capabilities, guard) {
    const names = [...capabilities];
    return async request => JSON.parse(JSON.stringify(await Wire.handle(JSON.parse(JSON.stringify(request)), stores, names, guard)));
  }

  /** @param {any} request @param {Set<string>} capabilities */
  static #check(request, capabilities) {
    const plain = (/** @type {any} */ value) => value !== null && typeof value === 'object' && !Array.isArray(value);
    if (!plain(request)) throw new Wire.RequestError(Wire.NOT_REQUEST, 'the request is not an object');
    const { using, methodCalls } = request;
    if (!Array.isArray(using) || !using.length || !using.every(name => typeof name === 'string')) throw new Wire.RequestError(Wire.NOT_REQUEST, '`using` must be a non-empty list of texts');
    if (!Array.isArray(methodCalls)) throw new Wire.RequestError(Wire.NOT_REQUEST, '`methodCalls` must be a list');
    const unknown = using.filter(name => !capabilities.has(name));
    if (unknown.length) throw new Wire.RequestError(Wire.UNKNOWN_CAPABILITY, `not accepted: ${unknown.join(', ')}`);
  }

  /** @param {any} call @param {Record<string, any>} stores @param {Function} guard @returns {Promise<[string, any, string]>} */
  static async #answer(call, stores, guard) {
    const wellFormed = Array.isArray(call) && call.length === 3 && typeof call[0] === 'string' && call[1] !== null && typeof call[1] === 'object' && !Array.isArray(call[1]) && typeof call[2] === 'string';
    if (!wellFormed) return ['error', { type: 'invalidArguments' }, Array.isArray(call) && typeof call[2] === 'string' ? call[2] : ''];
    const [name, args, callId] = call;
    const [kind, verb, ...rest] = name.split('/');
    const store = Object.hasOwn(stores, kind) ? stores[kind] : undefined;
    if (rest.length || !Wire.VERBS.includes(verb) || typeof store?.[verb] !== 'function') return ['error', { type: 'unknownMethod' }, callId];
    const given = Object.fromEntries(Object.entries(args).filter(([key]) => !Wire.IGNORED.includes(key)));
    try {
      return [name, await store[verb](await guard(kind, verb, given)), callId];
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      return ['error', { type: error.type }, callId];
    }
  }

  /**
   * @param {Wire.RequestError} error
   * @returns {{type: string, status: 400, detail?: string}} El cuerpo de un 400 (RFC 7807, `application/problem+json`)
   */
  static problemDetails(error) {
    return { type: error.type, status: 400, ...(error.detail && { detail: error.detail }) };
  }
}
