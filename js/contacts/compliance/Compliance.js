// @ts-check

/**
 * Las pruebas de cumplimiento del contrato de los almacenes (`cases.json`, explicado en `README.md`): lee los casos como datos, los pasa a un almacen y
 * dice cual no contesta lo que debe. No sabe de `node:test` ni de ficheros, para que sirva en un navegador; quien lo llama le da los casos ya leidos.
 */
export class Compliance {
  /**
   * @typedef {{verb: string, args: any, expect: {response?: any, contains?: any, error?: string}, capture?: Record<string, string>}} Compliance.Step
   * @typedef {{name: string, optional?: string, conditions: string, items: string | any[], steps: Compliance.Step[]}} Compliance.Case
   * @typedef {{looseRoles: string[], datasets: Record<string, any[]>, cases: Compliance.Case[]}} Compliance.Cases
   * @typedef {(setup: {items: any[], conditions: string}) => any | Promise<any>} Compliance.MakeStore Un almacen nuevo con esos objetos y esas condiciones
   *   (`entries` o `memberships`)
   */

  /**
   * @param {Compliance.Cases} data El contenido de `cases.json`
   * @param {Compliance.MakeStore} makeStore
   * @param {string[] | null} [features] Lo opcional que sabe hacer el almacen (el `optional` de los casos); sin decirlo, todo
   * @returns {Promise<{name: string, error: Error | null}[]>} Cada caso con su fallo, si lo tuvo; los que piden lo que el almacen no sabe, no salen
   */
  static async run(data, makeStore, features = null) {
    const results = [];
    for (const testCase of data.cases.filter(one => Compliance.applies(one, features))) {
      results.push({ name: testCase.name, error: await Compliance.runCase(testCase, makeStore, data.datasets).then(() => null, error => error) });
    }
    return results;
  }

  /**
   * @param {Compliance.Case} testCase
   * @param {string[] | null} [features] Lo opcional que sabe hacer el almacen; sin decirlo, todo
   * @returns {boolean} Si el caso es para ese almacen: el que no es opcional, o el opcional que el almacen sabe
   */
  static applies(testCase, features = null) {
    return testCase.optional === undefined || features === null || features.includes(testCase.optional);
  }

  /**
   * @param {Compliance.Case} testCase
   * @param {Compliance.MakeStore} makeStore
   * @param {Record<string, any[]>} [datasets] Los conjuntos con nombre a los que puede apuntar `items`
   * @returns {Promise<void>}
   * @throws {Error} Con el paso que no cumple y por que
   */
  static async runCase(testCase, makeStore, datasets = {}) {
    const items = typeof testCase.items === 'string' ? datasets[testCase.items] : testCase.items;
    const store = await makeStore({ items: structuredClone(items), conditions: testCase.conditions });
    /** @type {Record<string, any>} */
    const captured = {};

    for (const [index, { verb, args, expect, capture = {} }] of testCase.steps.entries()) {
      const where = `step ${index + 1} (${verb})`;
      /** @type {any} */
      let response;
      try {
        response = await store[verb](Compliance.#resolve(args, captured));
      } catch (error) {
        const type = /** @type {any} */ (error)?.type;
        if (expect.error === undefined) throw new Error(`${where}: it failed with ${type ?? error}`);
        if (type !== expect.error) throw new Error(`${where}: expected the error ${expect.error}, got ${type ?? error}`);
        continue;
      }
      if (expect.error !== undefined) throw new Error(`${where}: expected the error ${expect.error}, got an answer ${JSON.stringify(response)}`);

      const wrong = 'response' in expect
        ? Compliance.#differences(Compliance.#resolve(expect.response, captured), response, false, '')
        : Compliance.#differences(Compliance.#resolve(expect.contains, captured), response, true, '');
      if (wrong) throw new Error(`${where}: ${wrong}; the answer was ${JSON.stringify(response)}`);

      for (const [name, path] of Object.entries(capture)) {
        const value = path.split('.').reduce((from, key) => from?.[key], response);
        if (value === undefined || value === null) throw new Error(`${where}: there is nothing at ${path} to capture as ${name}`);
        captured[name] = value;
      }
    }
  }

  /** @param {any} value @returns {{$ref?: string, $differs?: any} | null} Si es un `{ "$ref": nombre }` o un `{ "$differs": nombre }` */
  static #placeholder(value) {
    return value && typeof value === 'object' && !Array.isArray(value) && ('$ref' in value || '$differs' in value) ? value : null;
  }

  /** @param {any} value @param {Record<string, any>} captured @returns {any} Con cada `$ref` cambiado por lo capturado; en `$differs` el nombre pasa a ser lo capturado, para comparar luego */
  static #resolve(value, captured) {
    const holder = Compliance.#placeholder(value);
    if (holder?.$ref !== undefined) {
      if (!(holder.$ref in captured)) throw new Error(`nothing was captured as ${holder.$ref}`);
      return structuredClone(captured[holder.$ref]);
    }
    if (holder) {
      if (!(holder.$differs in captured)) throw new Error(`nothing was captured as ${holder.$differs}`);
      return { $differs: captured[/** @type {string} */ (holder.$differs)] };
    }
    if (Array.isArray(value)) return value.map(item => Compliance.#resolve(item, captured));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, Compliance.#resolve(item, captured)]));
    return value;
  }

  /**
   * @param {any} want
   * @param {any} got
   * @param {boolean} partial Si en un objeto solo cuentan las claves de `want` (un `{}` quiere decir vacio); las listas, siempre enteras
   * @param {string} at
   * @returns {string | null} Donde no coincide, o nada si coincide
   */
  static #differences(want, got, partial, at) {
    const holder = Compliance.#placeholder(want);
    if (holder?.$differs !== undefined) return typeof got === 'string' && got !== holder.$differs ? null : `${at || 'answer'} should be a text different from ${JSON.stringify(holder.$differs)}`;
    if (Array.isArray(want)) {
      if (!Array.isArray(got) || got.length !== want.length) return `${at || 'answer'} should be a list of ${want.length}`;
      return want.map((item, index) => Compliance.#differences(item, got[index], partial, `${at}[${index}]`)).find(Boolean) ?? null;
    }
    if (want && typeof want === 'object') {
      if (!got || typeof got !== 'object' || Array.isArray(got)) return `${at || 'answer'} should be an object`;
      const keys = Object.keys(want);
      const extra = Object.keys(got).filter(key => got[key] !== undefined && !keys.includes(key));
      if ((!partial || !keys.length) && extra.length) return `${at || 'answer'} has what it should not: ${extra.join(', ')}`;
      return keys.map(key => Compliance.#differences(want[key], got[key], partial, `${at}.${key}`)).find(Boolean) ?? null;
    }
    return Object.is(want, got) ? null : `${at || 'answer'} should be ${JSON.stringify(want)}`;
  }
}
