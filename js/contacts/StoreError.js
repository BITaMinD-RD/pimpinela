// @ts-check

/**
 * Lo que sale mal al preguntar a un almacen (`ListStore` o cualquier otro adaptador), con los nombres de JMAP (RFC 8620): `type` dice que ha pasado
 * (`stateMismatch`, `unsupportedFilter`, `unsupportedSort`, `cannotCalculateChanges`, `invalidArguments`, `anchorNotFound`, `invalidPatch`...), para
 * que quien llama decida sin leer el texto.
 *
 * Esto es lo que falla de una llamada entera. Lo que falla de un solo objeto dentro de `set` no se lanza: vuelve en `notCreated`, `notUpdated` o
 * `notDestroyed` como un `StoreError.SetError`, y los demas objetos siguen.
 */
export class StoreError extends Error {
  /** @type {string} */
  type;

  /**
   * @param {string} type
   * @param {string} [description]
   */
  constructor(type, description = '') {
    super(description ? `${type}: ${description}` : type);
    this.name = 'StoreError';
    this.type = type;
  }

  /**
   * @param {string} type `notFound`, `forbidden`, `invalidPatch`, `invalidProperties`...
   * @param {string} [description]
   * @param {string[]} [properties] Con `invalidProperties`, cuales
   * @returns {StoreError.SetError} Lo que le pasa a un objeto de un `set`
   */
  static setError(type, description, properties) {
    return { type, ...(description && { description }), ...(properties && { properties }) };
  }
}

/**
 * @typedef {{type: string, description?: string, properties?: string[]}} StoreError.SetError
 */
