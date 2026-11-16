// @ts-check

import { StoreError } from './StoreError.js';

/**
 * Un almacen que esta al otro lado de la red, con los cuatro verbos de JMAP (`ListStore`): cada verbo arma un pedido de una sola llamada, con el cable de
 * `WIRE.md` (el de Rosetta), y lo manda con `send`. Quien lo usa no sabe que no esta aqui. Un `error` de la llamada se lanza como lo lanza `ListStore`, un
 * `StoreError` con su `type` (`stateMismatch`, `forbidden`...); lo que falla de un objeto de un `set` vuelve en la respuesta, como siempre.
 *
 * No tiene `state` al momento (lo sabe el servidor): se pregunta con `get`, `query` o `changes`, que lo traen.
 */
export class WireStore {
  /** El id de la unica llamada de cada pedido */
  static CALL_ID = '0';

  /**
   * Un `send` sobre `fetch`: `POST` de un json a la misma direccion, con las credenciales de la pagina. Un 400 es un fallo de todo el pedido (`StoreError` con el
   * `type` de su cuerpo, RFC 7807); cualquier otro que no sea un 2xx, un `Error` con el codigo.
   *
   * @param {string} url
   * @param {{fetch?: typeof fetch, headers?: Record<string, string>}} [options] `headers`: los de la aplicacion (una cabecera de proteccion, por ejemplo)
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
   * @param {WireStore.Send} options.send Manda un pedido y trae su respuesta, los dos ya en json (`WireStore.http`)
   * @param {string} options.kind El tipo de este almacen en el cable (`entries`, `memberships`...)
   * @param {string} options.capability La capacidad que la aplicacion acepta en `using`
   */
  constructor({ send, kind, capability }) {
    this.#send = send;
    this.#kind = kind;
    this.#capability = capability;
  }

  /**
   * @param {string} verb
   * @param {Record<string, any>} args
   * @returns {Promise<any>} El resultado de la llamada
   * @throws {StoreError} Si la llamada vuelve como `error`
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
