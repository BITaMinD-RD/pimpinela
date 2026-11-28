// @ts-check

import { StoreError } from 'pimpinela-core/StoreError.js';

/**
 * A change to an object, field by field, like JMAP's `PatchObject` (RFC 8620, 5.3): each key is a path inside the object (`name`,
 * `address/postalCode`, `telephone/0/value`; a JSON pointer without the leading slash) and its value, what stays there. `null` removes the field.
 *
 * That way two that change different fields of the same entry do not overwrite each other, and an adapter that only knows how to write the whole entry writes it with the result.
 *
 * Rules, those of JMAP: the path above has to exist; in a list only an element that is already there is changed (to add or remove, the whole list
 * is set); and no key can be the beginning of another. If one fails none is applied.
 */
export class Patch {
  /**
   * @param {string} path
   * @returns {string[]} Its steps, with `~1` and `~0` undone
   */
  static steps(path) {
    return path.split('/').map(step => step.replace(/~1/g, '/').replace(/~0/g, '~'));
  }

  /**
   * @param {Record<string, any>} object Not touched
   * @param {Record<string, any>} patch
   * @returns {Record<string, any>} A copy with the change made
   * @throws {StoreError} `invalidPatch`
   */
  static apply(object, patch) {
    const paths = Object.keys(patch);
    const clash = paths.find(path => paths.some(other => other !== path && other.startsWith(`${path}/`)));
    if (clash !== undefined) throw new StoreError('invalidPatch', `"${clash}" is the start of another path`);

    const result = structuredClone(object);
    for (const path of paths) {
      const steps = Patch.steps(path);
      const last = /** @type {string} */ (steps.pop());
      /** @type {any} */
      let parent = result;
      for (const step of steps) {
        parent = Patch.#isIndex(parent, step) || (parent && typeof parent === 'object' && !Array.isArray(parent) && Object.hasOwn(parent, step)) ? parent[step] : undefined;
        if (!parent || typeof parent !== 'object') throw new StoreError('invalidPatch', `"${path}": its parent does not exist`);
      }
      const value = patch[path];
      if (Array.isArray(parent)) {
        if (!Patch.#isIndex(parent, last) || value === null) throw new StoreError('invalidPatch', `"${path}": a list is changed whole, or one item that is already there`);
        parent[Number(last)] = structuredClone(value);
      } else if (value === null) delete parent[last];
      else parent[last] = structuredClone(value);
    }
    return result;
  }

  /** @param {any} list @param {string} step @returns {boolean} Whether it is the place of an element that is already in the list */
  static #isIndex(list, step) {
    return Array.isArray(list) && /^(0|[1-9]\d*)$/.test(step) && Number(step) < list.length;
  }
}
