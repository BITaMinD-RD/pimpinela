// @ts-check

/**
 * What goes wrong when asking a store (`ListStore` or any other adapter), with JMAP's names (RFC 8620): `type` says what happened
 * (`stateMismatch`, `unsupportedFilter`, `unsupportedSort`, `cannotCalculateChanges`, `invalidArguments`, `anchorNotFound`, `invalidPatch`...), so
 * that whoever calls decides without reading the text.
 *
 * This is what fails for a whole call. What fails for a single object inside `set` is not thrown: it comes back in `notCreated`, `notUpdated` or
 * `notDestroyed` as a `StoreError.SetError`, and the other objects go on.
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
   * @returns {StoreError.SetError} What happens to an object of a `set`
   */
  static setError(type, description, properties) {
    return { type, ...(description && { description }), ...(properties && { properties }) };
  }
}

/**
 * @typedef {{type: string, description?: string, properties?: string[]}} StoreError.SetError
 */
