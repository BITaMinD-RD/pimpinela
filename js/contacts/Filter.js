// @ts-check

import { StoreError } from './StoreError.js';

/**
 * El filtro de una busqueda, como en JMAP (RFC 8620, 5.5): una condicion (`{ role: 'site', text: 'pinar' }`: todo lo que dice tiene que cumplirse) o
 * varias juntadas con un operador (`{ operator: 'OR', conditions: [...] }`, con `AND`, `OR` y `NOT`: ninguna). Sin filtro, o con una condicion vacia,
 * vale todo.
 *
 * Que condiciones hay no se sabe aqui: las da quien busca, en una tabla por nombre (`Conditions.js`). La que no esta en la tabla no se ignora: es un
 * `unsupportedFilter`, para que quien pregunta sepa que este almacen no sabe contestar eso.
 *
 * @typedef {Record<string, any>} Filter.Condition
 * @typedef {{operator: 'AND' | 'OR' | 'NOT', conditions: Filter.Any[]}} Filter.Operator
 * @typedef {Filter.Condition | Filter.Operator} Filter.Any
 *
 * Una condicion es una de dos formas. La corriente es una funcion que mira un objeto y lo que se pide (`(item, value) => boolean`). La otra es para la que
 * necesita ver la lista entera (los grupos de arriba de un grupo, que dependen de todas las pertenencias): `{ prepare: (list, value) => (item) => boolean }`,
 * que mira la lista una vez por busqueda y devuelve la funcion que se pasa luego a cada objeto. El que busca da la lista a `matcher`.
 *
 * @typedef {(item: any, value: any) => boolean} Filter.Test
 * @typedef {{prepare: (list: any[], value: any) => (item: any) => boolean}} Filter.Whole
 * @typedef {Record<string, Filter.Test | Filter.Whole>} Filter.Conditions
 */
export class Filter {
  /** Lo que hace cada operador con lo que dicen sus condiciones */
  static OPERATORS = /** @type {Record<string, (results: boolean[]) => boolean>} */ ({
    AND: results => results.every(Boolean),
    OR: results => results.some(Boolean),
    NOT: results => !results.some(Boolean)
  });

  /**
   * @param {Filter.Any | null | undefined} filter
   * @param {Filter.Conditions} conditions Las condiciones que se saben contestar
   * @param {any[]} [list] La lista que se busca, para las condiciones que la miran entera (`Filter.Whole`); se mira una vez, aqui, no por objeto
   * @returns {(item: any) => boolean} Se comprueba entero al hacerlo, antes de mirar ningun objeto
   * @throws {StoreError} `unsupportedFilter`
   */
  static matcher(filter, conditions, list = []) {
    if (filter === null || filter === undefined) return () => true;
    if (typeof filter !== 'object' || Array.isArray(filter)) throw new StoreError('invalidArguments', 'filter');

    if ('operator' in filter) {
      const combine = Filter.OPERATORS[filter.operator];
      if (!combine || !Array.isArray(filter.conditions)) throw new StoreError('unsupportedFilter', `operator ${filter.operator}`);
      const parts = filter.conditions.map((/** @type {Filter.Any} */ part) => Filter.matcher(part, conditions, list));
      return item => combine(parts.map(part => part(item)));
    }

    const names = Object.keys(filter);
    const unknown = names.find(name => !Object.hasOwn(conditions, name));
    if (unknown !== undefined) throw new StoreError('unsupportedFilter', unknown);
    const tests = names.map(name => {
      const [condition, value] = [conditions[name], /** @type {Filter.Condition} */ (filter)[name]];
      return typeof condition === 'function' ? (/** @type {any} */ item) => condition(item, value) : condition.prepare(list, value);
    });
    return item => tests.every(test => test(item));
  }

  /**
   * @param {unknown} text
   * @returns {string[]} Sus palabras, en minusculas y sin acentos
   */
  static words(text) {
    return String(text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean);
  }

  /**
   * Como pide JMAP for Contacts (RFC 9610, 3.3.1): sin mayusculas, y todas las palabras de lo que se busca tienen que estar, en cualquier orden.
   *
   * @param {unknown[]} texts Donde se busca; lo que no es un texto o un numero no cuenta
   * @param {unknown} query
   * @returns {boolean}
   */
  static hasText(texts, query) {
    const haystack = Filter.words(texts.filter(text => typeof text === 'string' || typeof text === 'number').join(' ')).join(' ');
    return Filter.words(query).every(word => haystack.includes(word));
  }
}
