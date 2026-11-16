// @ts-check

/** @import { OrganizationsEntry } from './OrganizationsEntry.js' */

/**
 * Lo que dicen de una cosa (un campo, un club, un equipo, una competicion) las fuentes que la conocen: cada proveedor (`footballdata`, `osm`,
 * `aemet`...) con su id y lo que cuenta, o `survey`, lo que has visto y apuntado tu, como llama OSM a lo observado en persona.
 *
 * La cosa lleva lo suyo arriba (su `name`, lo que corriges a mano) y sus fuentes en `sources`: lo que dijo cada una no se toca, asi que
 * corregir lo de arriba no pierde de donde vino. Una fuente tiene siempre `provider`; `ref`, `name` y lo demas (`lat`, `lon`,
 * `address`...) pueden faltar. Un proveedor puede dar dos ids a lo mismo (duplicados que se han fundido): dos fuentes.
 *
 * Son funciones sobre cualquier cosa con `sources`, sea la clase o su json, que es como trabaja el editor.
 */
export class Sources {
  /** El proveedor de lo apuntado a mano */
  static SURVEY = 'survey';

  /**
   * @param {{sources?: Sources.Source[]}} thing
   * @returns {Record<string, string | string[]>} El id en cada proveedor que la conoce, como `{footballdata: '373', osm: 'way/123'}`; con mas de
   *   un id, una lista. Las fuentes sin id (`survey`) no cuentan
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
   * @returns {string | undefined} El nombre que le da la primera fuente que lo dice: el del proveedor, aunque tu le hayas puesto otro
   */
  static nameOf(thing) {
    return (thing.sources ?? []).find(s => s.name)?.name;
  }

  /**
   * @param {Sources.Source} source
   * @returns {Sources.Source} Sin lo que no se sabe
   */
  static clean(source) {
    return /** @type {Sources.Source} */ (Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined)));
  }

  /**
   * @param {Sources.Source[]} a
   * @param {Sources.Source[]} b
   * @returns {Sources.Source[]} Las fuentes de las dos, sin repetir (el mismo proveedor y el mismo id), con las de `a` primero
   */
  static join(a, b) {
    const key = (/** @type {Sources.Source} */ s) => `${s.provider}|${s.ref ?? ''}`;
    const seen = new Set(a.map(key));
    return [...a, ...b.filter(s => !seen.has(key(s)))];
  }

  /**
   * Suma lo que dice una fuente: si ya hay una con ese proveedor y ese id, la completa; si no, se anade.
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
   * De unos ids por proveedor (`refs`) y lo que se sabe de ellos, a fuentes. Cada id es una fuente y la primera
   * lleva lo que se sabia del origen (`origin`); sin ids, nace una fuente `survey` con ello.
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
 * @typedef {object} Sources.Source Lo que dijo de una cosa una fuente
 * @property {string} provider Un proveedor (`footballdata`, `osm`, `aemet`...) o `survey`
 * @property {string} [ref] El id de la cosa en ese proveedor; `survey` no tiene
 * @property {string} [name]
 * @property {number} [lat]
 * @property {number} [lon]
 * @property {OrganizationsEntry.Address} [address]
 * @property {string} [photo]
 * @property {string} [fetched] AAAA-MM-DD en que se bajo la ficha del proveedor; falta si aun no se ha bajado
 */
