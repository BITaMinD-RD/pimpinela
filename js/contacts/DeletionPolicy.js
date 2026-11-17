// @ts-check

/**
 * Que pasa al borrar una entrada con lo que tiene dentro (lo que cuelga de ella por pertenencias, sea de la clase que sea): lo decide cada aplicacion, pasando
 * esto como datos. La libreria trae el mecanismo (`Deletion`) y un valor por defecto; no sabe de equipos ni de grupos.
 *
 * ```js
 * { default: { contents: 'detach', confirm: 'once', pinned: 'survives', pinnedSelf: 'allow' },
 *   except: [{ from: 'competitions', to: 'groups', contents: 'cascade' }] }
 * ```
 *
 * `default` vale para toda relacion (un contenedor y lo que tiene dentro); cada `except` la cambia para las que cumplen su `from` (la clase del que se borra), su
 * `to` (la de lo que tiene dentro) y su `role` (el `roleName` de la pertenencia), todos opcionales y cada uno una clase o una lista; vale el primero que encaja.
 * Las pertenencias cuyo extremo se borra se van siempre. Las opciones:
 *
 * - `contents`, que pasa con lo que hay dentro de lo que se borra: `block` (no se borra mientras tenga algo), `detach` (se borra y se queda lo de dentro, aunque
 *   quede suelto), `cascade` (se va tambien lo que solo estaba dentro de ello, y asi hacia abajo: lo que esta tambien dentro de otra cosa que se queda, solo se
 *   suelta) o `ask` (como `cascade`, pero cada entrada que se iria la decide quien pregunta).
 * - `confirm`: `once` (un resumen) o `each` (una por una). La libreria solo lo dice en el plan; pregunta la pantalla.
 * - `pinned`, que hace la chincheta (puesta solo a mano) en lo que se iria: `survives` (no se lo lleva, solo lo suelta), `blocks` (impide borrar lo de arriba), `ask`
 *   (se pregunta aunque lo demas se vaya a la vez) o `ignored` (no cuenta).
 * - `pinnedSelf` (solo en `default`): `protect` (una entrada con chincheta no se borra directamente: se quita antes) o `allow`.
 * - `keep`: una funcion de la aplicacion (`entry => boolean`: a quien sigues) que marca lo que se queda, aparte de la chincheta, y `kept`, que hace con ello
 *   lo mismo que `pinned` (`survives`, `blocks` o `ask`).
 * - `within`: que pasa con una entrada que esta dentro de otra (es su miembro) al borrarla, `detach` (se va su pertenencia) o `block` (no se borra mientras
 *   este colocada).
 *
 * `labels` da como se dice cada clase al contar lo que se va (`{teams: {one: 'equipo', many: 'equipos'}}`) y, en `relations`, una pertenencia.
 */
export class DeletionPolicy {
  /** Lo que hay si la aplicacion no dice nada */
  static DEFAULT = /** @type {const} */ ({ contents: 'detach', confirm: 'once', pinned: 'survives', pinnedSelf: 'allow', kept: 'survives', within: 'detach' });

  /** Los valores que admite cada opcion */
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
   * @throws {Error} Si una opcion tiene un valor que no existe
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
   * @param {string[]} from Las clases de lo que se borra
   * @param {string[]} to Las de lo que tiene dentro
   * @param {string | undefined} [role] El `roleName` de la pertenencia
   * @returns {DeletionPolicy.Rule & {to?: string[]}} Lo que vale para esa relacion: el primer `except` que encaja sobre `default`; `to` es el suyo, si lo dice
   */
  rule(from, to, role) {
    const has = (/** @type {string[] | undefined} */ wanted, /** @type {string[]} */ kinds) => !wanted || kinds.some(kind => wanted.includes(kind));
    const found = this.except.find(e => has(e.from, from) && has(e.to, to) && (e.role === undefined || e.role === role));
    return { ...this.default, ...found?.options, ...(found?.to && { to: found.to }) };
  }

  /** @returns {string} Si hay que confirmar una vez o una por una, de forma general */
  get confirm() {
    return /** @type {string} */ (this.default.confirm);
  }

  /** @returns {string} Si una entrada con chincheta se puede borrar directamente */
  get pinnedSelf() {
    return /** @type {string} */ (this.default.pinnedSelf);
  }

  /**
   * @param {string} kind
   * @returns {{one: string, many: string}} Como se dice una de esa clase
   */
  label(kind) {
    return this.labels[kind] ?? { one: 'entrada', many: 'entradas' };
  }

  /** @returns {{one: string, many: string}} Como se dice una pertenencia (`labels.relations`) */
  get relation() {
    return this.labels.relations ?? { one: 'pertenencia', many: 'pertenencias' };
  }
}

/**
 * @typedef {object} DeletionPolicy.Rule Las opciones de una relacion
 * @property {'block' | 'detach' | 'cascade' | 'ask'} [contents]
 * @property {'once' | 'each'} [confirm]
 * @property {'survives' | 'blocks' | 'ask' | 'ignored'} [pinned]
 * @property {'protect' | 'allow'} [pinnedSelf]
 * @property {(entry: any) => boolean} [keep]
 * @property {'survives' | 'blocks' | 'ask'} [kept]
 * @property {'detach' | 'block'} [within]
 */

/**
 * @typedef {DeletionPolicy.Rule & {from?: string | string[], to?: string | string[], role?: string}} DeletionPolicy.Exception Una excepcion, como se escribe
 */

/**
 * @typedef {object} DeletionPolicy.Except Una excepcion ya leida
 * @property {string[]} [from]
 * @property {string[]} [to]
 * @property {string} [role]
 * @property {DeletionPolicy.Rule} options
 */

/**
 * @typedef {object} DeletionPolicy.Data La politica, como la da una aplicacion
 * @property {DeletionPolicy.Rule} [default]
 * @property {DeletionPolicy.Exception[]} [except]
 * @property {Record<string, {one: string, many: string}>} [labels]
 */
