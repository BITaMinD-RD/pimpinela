// @ts-check

/**
 * What the sources that know it say about a thing (a company, a department, a site, an event): each provider (`odoo`, `osm`,
 * `ldap`...) with its id and what it tells, or `survey`, what you have seen and noted yourself, as OSM calls what is observed in person.
 *
 * The thing carries its own above (its `name`, what you correct by hand) and its sources in `sources`: what each one said is not touched, so
 * correcting what is above does not lose where it came from. A source always has `provider`; `ref`, `name` and the rest (`lat`, `lon`,
 * `address`...) may be missing. A provider can give two ids to the same thing (duplicates that were merged): two sources.
 *
 * They are functions over anything with `sources`, whether the class or its json, which is how the editor works.
 */
export class Sources {
  /** The provider of what is noted by hand */
  static SURVEY = 'survey';

  /**
   * @param {{sources?: Sources.Source[]}} thing
   * @returns {Record<string, string | string[]>} The id in each provider that knows it, like `{odoo: '373', osm: 'way/123'}`; with more than
   *   one id, a list. Sources without an id (`survey`) do not count
   */
  static refsOf(thing) {
    /** @type {Record<string, string[]>} */
    const byProvider = {};
    for (const { provider, ref } of thing.sources ?? []) {
      if (ref !== undefined) (byProvider[provider] ??= []).push(ref);
    }
    return Object.fromEntries(Object.entries(byProvider).map(([p, ids]) => [p, ids.length === 1 ? ids[0] : ids]));
  }

  /**
   * @param {{sources?: Sources.Source[]}} thing
   * @param {string} provider
   * @returns {Sources.Source | undefined} La primera fuente de ese proveedor
   */
  static of(thing, provider) {
    return (thing.sources ?? []).find(s => s.provider === provider);
  }

  /**
   * @param {{sources?: Sources.Source[]}} thing
   * @returns {string | undefined} The name given by the first source that says it: the provider's, even if you have set another
   */
  static nameOf(thing) {
    return (thing.sources ?? []).find(s => s.name)?.name;
  }

  /**
   * @param {Sources.Source} source
   * @returns {Sources.Source} Without what is not known
   */
  static clean(source) {
    return /** @type {Sources.Source} */ (Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined)));
  }

  /**
   * @param {Sources.Source[]} a
   * @param {Sources.Source[]} b
   * @returns {Sources.Source[]} The sources of both, without repeats (the same provider and the same id), with those of `a` first
   */
  static join(a, b) {
    const key = (/** @type {Sources.Source} */ s) => `${s.provider}|${s.ref ?? ''}`;
    const seen = new Set(a.map(key));
    return [...a, ...b.filter(s => !seen.has(key(s)))];
  }

  /**
   * Adds what a source says: if there is already one with that provider and that id, it completes it; if not, it is added.
   *
   * @param {Sources.Source[]} sources Se cambia
   * @param {Sources.Source} said
   * @returns {Sources.Source[]} `sources`
   */
  static add(sources, said) {
    const { provider, ref, ...rest } = Sources.clean(said);
    const known = sources.find(s => s.provider === provider && s.ref === ref);
    if (known) Object.assign(known, rest);
    else sources.push({ provider, ...(ref !== undefined && { ref }), ...rest });
    return sources;
  }

  /**
   * From some ids per provider (`refs`) and what is known about them, to sources. Each id is a source and the first
   * carries what was known of the origin (`origin`); without ids, a `survey` source is born with it.
   *
   * @param {Record<string, string | string[]> | undefined} refs
   * @param {Omit<Sources.Source, 'provider' | 'ref'>} origin
   * @returns {Sources.Source[]}
   */
  static fromRefs(refs, origin) {
    const list = Object.entries(refs ?? {}).flatMap(([provider, r]) => [r].flat().map(ref => /** @type {Sources.Source} */ ({ provider, ref: String(ref) })));
    if (!list.length) list.push({ provider: Sources.SURVEY });
    list[0] = Sources.clean({ ...list[0], ...origin });
    return list;
  }
}

/**
 * @typedef {object} Sources.Source What a source said about a thing
 * @property {string} provider Un proveedor (`odoo`, `osm`, `ldap`...) o `survey`
 * @property {string} [ref] The id of the thing in that provider; `survey` has none
 * @property {string} [name]
 * @property {number} [lat]
 * @property {number} [lon]
 * @property {Record<string, any>} [address] What the provider said of the place, if it did (the parts of a postal address)
 * @property {string} [photo]
 * @property {string} [fetched] YYYY-MM-DD on which the provider's record was downloaded; missing if it has not been downloaded yet
 */
