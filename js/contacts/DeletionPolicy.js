// @ts-check

/**
 * What happens on deleting an entry with what it has inside (what hangs from it through memberships, of whatever kind): each application decides it, passing
 * this as data. The library brings the mechanism (`Deletion`) and a default value; it knows nothing about teams or groups.
 *
 * ```js
 * { default: { contents: 'detach', confirm: 'once', pinned: 'survives', pinnedSelf: 'allow' },
 *   except: [{ from: 'competitions', to: 'groups', contents: 'cascade' }] }
 * ```
 *
 * `default` applies to every relation (a container and what it has inside); each `except` changes it for those that meet its `from` (the kind of what is deleted), its
 * `to` (that of what is inside) and its `role` (the `roleName` of the membership), all optional and each one a kind or a list; the first one that fits applies.
 * Memberships whose end is deleted always go. The options:
 *
 * - `contents`, what happens to what is inside what is deleted: `block` (it is not deleted while it has anything), `detach` (it is deleted and what is inside stays, even if
 *   left loose), `cascade` (what was only inside it goes too, and so on downwards: what is also inside something else that stays is only
 *   let go) or `ask` (like `cascade`, but each entry that would go is decided by whoever asks).
 * - `confirm`: `once` (a summary) or `each` (one by one). The library only says it in the plan; the screen asks.
 * - `pinned`, what the pin (set by hand only) does on what would go: `survives` (it is not taken along, only let go), `blocks` (it prevents deleting what is above), `ask`
 *   (it is asked even if the rest goes at the same time) or `ignored` (it does not count).
 * - `pinnedSelf` (only in `default`): `protect` (an entry with a pin is not deleted directly: it is unpinned first) or `allow`.
 * - `keep`: a function of the application (`entry => boolean`: whom you follow) that marks what stays, apart from the pin, and `kept`, which does with it
 *   the same as `pinned` (`survives`, `blocks` or `ask`).
 * - `within`: what happens to an entry that is inside another (it is its member) on deleting it, `detach` (its membership goes) or `block` (it is not deleted while
 *   it is placed).
 *
 * `labels` says how each kind is named when counting what goes (`{teams: {one: 'team', many: 'teams'}}`) and, in `relations`, a membership.
 */
export class DeletionPolicy {
  /** What there is if the application says nothing */
  static DEFAULT = /** @type {const} */ ({ contents: 'detach', confirm: 'once', pinned: 'survives', pinnedSelf: 'allow', kept: 'survives', within: 'detach' });

  /** The values each option admits */
  static VALUES = /** @type {Record<string, readonly string[]>} */ ({
    contents: ['block', 'detach', 'cascade', 'ask'],
    confirm: ['once', 'each'],
    pinned: ['survives', 'blocks', 'ask', 'ignored'],
    pinnedSelf: ['protect', 'allow'],
    kept: ['survives', 'blocks', 'ask'],
    within: ['detach', 'block']
  });

  /** @type {DeletionPolicy.Rule} */
  default;

  /** @type {DeletionPolicy.Except[]} */
  except;

  /** @type {Record<string, {one: string, many: string}>} */
  labels;

  /**
   * @param {DeletionPolicy.Data} [data]
   * @throws {Error} If an option has a value that does not exist
   */
  constructor({ default: base = {}, except = [], labels = {} } = {}) {
    this.default = DeletionPolicy.#checked({ ...DeletionPolicy.DEFAULT, ...base });
    this.except = except.map(rule => {
      const { from, to, role, ...options } = rule;
      if ('pinnedSelf' in options) throw new Error('pinnedSelf solo se dice en default');
      return { from: DeletionPolicy.#list(from), to: DeletionPolicy.#list(to), role, options: DeletionPolicy.#checked(options) };
    });
    this.labels = labels;
  }

  /**
   * @param {DeletionPolicy | DeletionPolicy.Data | undefined} policy
   * @returns {DeletionPolicy}
   */
  static of(policy) {
    return policy instanceof DeletionPolicy ? policy : new DeletionPolicy(policy);
  }

  /** @param {string | string[] | undefined} value @returns {string[] | undefined} */
  static #list(value) {
    return value === undefined ? undefined : Array.isArray(value) ? value : [value];
  }

  /**
   * @template {Record<string, any>} T
   * @param {T} options
   * @returns {T}
   */
  static #checked(options) {
    for (const [key, value] of Object.entries(options)) {
      if (key === 'keep') {
        if (typeof value !== 'function') throw new Error('keep es una funcion');
      } else if (!DeletionPolicy.VALUES[key]?.includes(value)) throw new Error(`${key}: "${value}" no es un valor que exista`);
    }
    return options;
  }

  /**
   * @param {string[]} from The kinds of what is deleted
   * @param {string[]} to Those of what is inside
   * @param {string | undefined} [role] The `roleName` of the membership
   * @returns {DeletionPolicy.Rule & {to?: string[]}} What applies to that relation: the first `except` that fits over `default`; `to` is its own, if it says so
   */
  rule(from, to, role) {
    const has = (/** @type {string[] | undefined} */ wanted, /** @type {string[]} */ kinds) => !wanted || kinds.some(kind => wanted.includes(kind));
    const found = this.except.find(e => has(e.from, from) && has(e.to, to) && (e.role === undefined || e.role === role));
    return { ...this.default, ...found?.options, ...(found?.to && { to: found.to }) };
  }

  /** @returns {string} Whether to confirm once or one by one, in general */
  get confirm() {
    return /** @type {string} */ (this.default.confirm);
  }

  /** @returns {string} Whether an entry with a pin can be deleted directly */
  get pinnedSelf() {
    return /** @type {string} */ (this.default.pinnedSelf);
  }

  /**
   * @param {string} kind
   * @returns {{one: string, many: string}} How one of that kind is said
   */
  label(kind) {
    return this.labels[kind] ?? { one: 'entrada', many: 'entradas' };
  }

  /** @returns {{one: string, many: string}} How a membership is said (`labels.relations`) */
  get relation() {
    return this.labels.relations ?? { one: 'pertenencia', many: 'pertenencias' };
  }
}

/**
 * @typedef {object} DeletionPolicy.Rule The options of a relation
 * @property {'block' | 'detach' | 'cascade' | 'ask'} [contents]
 * @property {'once' | 'each'} [confirm]
 * @property {'survives' | 'blocks' | 'ask' | 'ignored'} [pinned]
 * @property {'protect' | 'allow'} [pinnedSelf]
 * @property {(entry: any) => boolean} [keep]
 * @property {'survives' | 'blocks' | 'ask'} [kept]
 * @property {'detach' | 'block'} [within]
 */

/**
 * @typedef {DeletionPolicy.Rule & {from?: string | string[], to?: string | string[], role?: string}} DeletionPolicy.Exception An exception, as it is written
 */

/**
 * @typedef {object} DeletionPolicy.Except An exception already read
 * @property {string[]} [from]
 * @property {string[]} [to]
 * @property {string} [role]
 * @property {DeletionPolicy.Rule} options
 */

/**
 * @typedef {object} DeletionPolicy.Data The policy, as an application gives it
 * @property {DeletionPolicy.Rule} [default]
 * @property {DeletionPolicy.Exception[]} [except]
 * @property {Record<string, {one: string, many: string}>} [labels]
 */
