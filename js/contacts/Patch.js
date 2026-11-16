// @ts-check

import { StoreError } from './StoreError.js';

/**
 * Un cambio a un objeto, campo a campo, como el `PatchObject` de JMAP (RFC 8620, 5.3): cada clave es un camino dentro del objeto (`name`,
 * `address/postalCode`, `telephone/0/value`; un puntero JSON sin la barra del principio) y su valor, lo que queda ahi. `null` quita el campo.
 *
 * Asi dos que cambian campos distintos de la misma entrada no se pisan, y un adaptador que solo sabe escribir la entrada entera la escribe con lo que sale.
 *
 * Reglas, las de JMAP: el camino de arriba tiene que existir; en una lista solo se cambia un elemento que ya esta (para añadir o quitar se pone la lista
 * entera); y ninguna clave puede ser el principio de otra. Si una falla no se aplica ninguna.
 */
export class Patch {
  /**
   * @param {string} path
   * @returns {string[]} Sus pasos, con `~1` y `~0` deshechos
   */
  static steps(path) {
    return path.split('/').map(step => step.replace(/~1/g, '/').replace(/~0/g, '~'));
  }

  /**
   * @param {Record<string, any>} object No se toca
   * @param {Record<string, any>} patch
   * @returns {Record<string, any>} Una copia con el cambio hecho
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

  /** @param {any} list @param {string} step @returns {boolean} Si es el sitio de un elemento que ya esta en la lista */
  static #isIndex(list, step) {
    return Array.isArray(list) && /^(0|[1-9]\d*)$/.test(step) && Number(step) < list.length;
  }
}
