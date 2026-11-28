// @ts-check

import { StoreError } from './StoreError.js';

/**
 * A store on the other side of the network, with the four JMAP verbs (`ListStore`): each verb builds a request of a single call, with the wire format of
 * `core/spec/WIRE.md` (Pimpinela's), and sends it with `send`. Whoever uses it does not know it is not here. An `error` of the call is thrown as `ListStore` throws it, a
 * `StoreError` with its `type` (`stateMismatch`, `forbidden`...); what fails for a single object of a `set` comes back in the response, as always.
 *
 * It has no `state` at hand (the server knows it): it is asked with `get`, `query` or `changes`, which bring it.
 */
export class WireStore {
  /** The id of the only call of each request */
  static CALL_ID = '0';

  /**
   * A `send` over `fetch`: `POST` of a json to the same address, with the page's credentials. A 400 is a failure of the whole request (`StoreError` with the
   * `type` of its body, RFC 7807); any other that is not a 2xx, an `Error` with the code.
   *
   * @param {string} url
   * @param {{fetch?: typeof fetch, headers?: Record<string, string>}} [options] `headers`: those of the application (a protection header, for example)
   * @returns {WireStore.Send}
   */
  static http(url, { fetch = globalThis.fetch.bind(globalThis), headers = {} } = {}) {
    return async request => {
      const response = await fetch(url, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(request)
      });
      if (response.status === 400) {
        const problem = await response.json().catch(() => null);
        throw new StoreError(typeof problem?.type === 'string' ? problem.type : 'invalidArguments');
      }
      if (!response.ok) throw new Error(`El servidor contesta ${response.status}`);
      return response.json();
    };
  }

  /** @type {WireStore.Send} */
  #send;

  /** @type {string} */
  #kind;

  /** @type {string} */
  #capability;

  /**
   * @param {object} options
   * @param {WireStore.Send} options.send Sends a request and brings its response, both already in json (`WireStore.http`)
   * @param {string} options.kind The type of this store on the wire (`entries`, `memberships`, `CalendarEvent`...)
   * @param {string} options.capability The capability the application accepts in `using`
   */
  constructor({ send, kind, capability }) {
    this.#send = send;
    this.#kind = kind;
    this.#capability = capability;
  }

  /**
   * @param {string} verb
   * @param {Record<string, any>} args
   * @returns {Promise<any>} The result of the call
   * @throws {StoreError} If the call comes back as `error`
   */
  async #call(verb, args) {
    const request = { using: [this.#capability], methodCalls: [[`${this.#kind}/${verb}`, args, WireStore.CALL_ID]] };
    const [name, result] = (await this.#send(request)).methodResponses[0];
    if (name === 'error') throw new StoreError(result.type);
    return result;
  }

  /** @param {Parameters<import('./ListStore.js').ListStore['get']>[0]} [args] @returns {ReturnType<import('./ListStore.js').ListStore['get']>} */
  get(args = {}) {
    return this.#call('get', args ?? {});
  }

  /** @param {Parameters<import('./ListStore.js').ListStore['query']>[0]} [args] @returns {ReturnType<import('./ListStore.js').ListStore['query']>} */
  query(args = {}) {
    return this.#call('query', args ?? {});
  }

  /** @param {Parameters<import('./ListStore.js').ListStore['set']>[0]} [args] @returns {ReturnType<import('./ListStore.js').ListStore['set']>} */
  set(args = {}) {
    return this.#call('set', args ?? {});
  }

  /** @param {Parameters<import('./ListStore.js').ListStore['changes']>[0]} args @returns {ReturnType<import('./ListStore.js').ListStore['changes']>} */
  changes(args) {
    return this.#call('changes', args);
  }
}

/**
 * @typedef {(request: {using: string[], methodCalls: [string, Record<string, any>, string][]}) => Promise<{methodResponses: [string, any, string][]}>} WireStore.Send
 */
