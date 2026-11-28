// @ts-check

import { StoreError } from './StoreError.js';

/**
 * The filter of a search, as in JMAP (RFC 8620, 5.5): one condition (`{ role: 'site', text: 'pinar' }`: everything it says has to be met) or
 * several joined with an operator (`{ operator: 'OR', conditions: [...] }`, with `AND`, `OR` and `NOT`: none). Without a filter, or with an empty condition,
 * everything matches.
 *
 * Which conditions exist is not known here: whoever searches gives them, in a table by name (the package that owns the type has it: contacts, `Conditions.js`). One that is not in the table is not ignored: it is an
 * `unsupportedFilter`, so that whoever asks knows this store cannot answer that.
 *
 * @typedef {Record<string, any>} Filter.Condition
 * @typedef {{operator: 'AND' | 'OR' | 'NOT', conditions: Filter.Any[]}} Filter.Operator
 * @typedef {Filter.Condition | Filter.Operator} Filter.Any
 *
 * A condition is one of two forms. The usual one is a function that looks at an object and what is asked (`(item, value) => boolean`). The other is for one that
 * needs to see the whole list (the groups above a group, which depend on all the memberships of contacts): `{ prepare: (list, value) => (item) => boolean }`,
 * which looks at the list once per search and returns the function that is then passed to each object. Whoever searches gives the list to `matcher`.
 *
 * @typedef {(item: any, value: any) => boolean} Filter.Test
 * @typedef {{prepare: (list: any[], value: any) => (item: any) => boolean}} Filter.Whole
 * @typedef {Record<string, Filter.Test | Filter.Whole>} Filter.Conditions
 */
export class Filter {
  /** What each operator does with what its conditions say */
  static OPERATORS = /** @type {Record<string, (results: boolean[]) => boolean>} */ ({
    AND: results => results.every(Boolean),
    OR: results => results.some(Boolean),
    NOT: results => !results.some(Boolean)
  });

  /**
   * @param {Filter.Any | null | undefined} filter
   * @param {Filter.Conditions} conditions The conditions that can be answered
   * @param {any[]} [list] The list being searched, for the conditions that look at it whole (`Filter.Whole`); it is looked at once, here, not per object
   * @returns {(item: any) => boolean} It is checked whole when made, before looking at any object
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
   * @returns {string[]} Its words, in lowercase and without accents
   */
  static words(text) {
    return String(text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean);
  }

  /**
   * As JMAP for Contacts asks (RFC 9610, 3.3.1), and every package that searches text uses it: ignoring case, and all the words of what is searched have to be there, in any order.
   *
   * @param {unknown[]} texts Where it is searched; what is not a text or a number does not count
   * @param {unknown} query
   * @returns {boolean}
   */
  static hasText(texts, query) {
    const haystack = Filter.words(texts.filter(text => typeof text === 'string' || typeof text === 'number').join(' ')).join(' ');
    return Filter.words(query).every(word => haystack.includes(word));
  }
}
