// @ts-check

/**
 * The compliance tests of the store contract (`cases.json`, explained in `core/spec/compliance/README.md`): it reads the cases as data, passes them to a store and
 * says which one does not answer what it should. It knows nothing about `node:test` or files, so that it works in a browser; whoever calls it gives it the cases already read.
 */
export class Compliance {
  /**
   * @typedef {{verb: string, args: any, expect: {response?: any, contains?: any, error?: string}, capture?: Record<string, string>}} Compliance.Step
   * @typedef {{name: string, optional?: string, conditions: string, items: string | any[], steps: Compliance.Step[]}} Compliance.Case
   * @typedef {{datasets: Record<string, any[]>, cases: Compliance.Case[], [key: string]: any}} Compliance.Cases The file; a package may carry other keys at the top (contacts: `looseRoles`), which are for whoever makes its stores
   * @typedef {(setup: {items: any[], conditions: string}) => any | Promise<any>} Compliance.MakeStore A new store with those objects and the name of the table of conditions
   *   the package defines (contacts: `entries` or `memberships`; events: `events` or `calendars`)
   */

  /**
   * @param {Compliance.Cases} data El contenido de `cases.json`
   * @param {Compliance.MakeStore} makeStore
   * @param {string[] | null} [features] The optional things the store can do (the `optional` of the cases); without it, everything
   * @returns {Promise<{name: string, error: Error | null}[]>} Each case with its failure, if it had one; those that ask for what the store cannot do do not appear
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
   * @param {string[] | null} [features] The optional things the store can do; without it, everything
   * @returns {boolean} Whether the case is for that store: the one that is not optional, or the optional one the store can do
   */
  static applies(testCase, features = null) {
    return testCase.optional === undefined || features === null || features.includes(testCase.optional);
  }

  /**
   * @param {Compliance.Case} testCase
   * @param {Compliance.MakeStore} makeStore
   * @param {Record<string, any[]>} [datasets] The named sets that `items` can point to
   * @returns {Promise<void>}
   * @throws {Error} With the step that fails and why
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

  /** @param {any} value @returns {{$ref?: string, $differs?: any} | null} Whether it is a `{ "$ref": name }` or a `{ "$differs": name }` */
  static #placeholder(value) {
    return value && typeof value === 'object' && !Array.isArray(value) && ('$ref' in value || '$differs' in value) ? value : null;
  }

  /** @param {any} value @param {Record<string, any>} captured @returns {any} With each `$ref` replaced by what was captured; in `$differs` the name becomes what was captured, to compare later */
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
   * @param {boolean} partial Whether in an object only the keys of `want` count (a `{}` means empty); lists, always whole
   * @param {string} at
   * @returns {string | null} Where it does not match, or nothing if it does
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
