// @ts-check

import { Filter } from './Filter.js';
import { Membership } from './Membership.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';

/**
 * Encontrar entradas repetidas, para fundirlas con el editor (`merge`). Es un plugin: no cambia el contrato, solo lee una lista de entradas y sus
 * pertenencias y propone. No lee ni escribe en ningun almacen y no sabe de pantallas.
 *
 * **Se funden solas** (`find().auto`) dos cosas, y solo dos:
 * - `sameSource`: comparten una fuente con el mismo `provider` y el mismo `ref`. Es la misma cosa se llame como se llame; las fuentes sin `ref` (`survey`) no cuentan.
 * - `identical`: los mismos campos (todo menos el `id`) **y** las mismas pertenencias: los mismos grupos con el mismo rol (`roleName`) y los mismos miembros con el
 *   suyo, comparados como conjuntos. No cuentan su id, su `pref` ni su `position`: son el orden, no lo que dicen.
 *
 * **Todo lo demas solo se propone** (`find().proposals`) y lo decide una persona: el mismo nombre (`sameName`, con el nombre que se ve, el del padre incluido) o un
 * mismo telefono o correo (`sameValue`). Un mismo nombre no basta nunca: dos equipos «B» de clubes distintos son cosas distintas, y por eso no se funden solos.
 *
 * Los grupos son transitivos: si A y B comparten fuente y B y C otra, los tres son uno. De cada grupo se queda (`keep`) el que mas pertenencias tiene
 * apuntandole (las suyas y las de sus miembros), que es el que mas cosas rompe si se va; a igual cuenta, el primero de la lista, que es el mas antiguo
 * (las entradas no llevan fecha y los almacenes añaden al final). Los demas se funden en el con `mergeAll`.
 *
 * El parecido entre entradas (`rank`) usa solo la normalizacion de esta libreria (`Filter.words`); quien quiera uno mas tolerante (faltas de ortografia) le da
 * su propia funcion `similarity`.
 */
export class Duplicates {
  /**
   * @param {any[]} entries De una clase (`persons`, `teams`): se compara dentro de ella
   * @param {any[]} memberships
   * @returns {Duplicates.Found}
   */
  static find(entries, memberships) {
    const ctx = Duplicates.#context(entries, memberships);
    const index = new Map(entries.map((e, i) => [e.id, i]));

    /** @type {Duplicates.Link[]} */
    const autoLinks = [];
    /** @type {Map<string, string[]>} */
    const bySource = new Map();
    /** @type {Map<string, string[]>} */
    const bySignature = new Map();
    for (const entry of entries) {
      for (const key of new Set((entry.sources ?? []).filter((/** @type {any} */ s) => s.ref !== undefined && s.ref !== '').map((/** @type {any} */ s) => `${s.provider}\u0000${s.ref}`))) {
        bySource.set(key, [...(bySource.get(key) ?? []), entry.id]);
      }
      const signature = `${Duplicates.#canonical(Duplicates.#fieldsOf(entry))}\u0001${ctx.signatureOf(entry.id)}`;
      bySignature.set(signature, [...(bySignature.get(signature) ?? []), entry.id]);
    }
    for (const [key, ids] of bySource) {
      if (ids.length > 1) { const [provider, ref] = key.split('\u0000'); autoLinks.push({ reason: 'sameSource', ids, provider, ref }); }
    }
    for (const ids of bySignature.values()) if (ids.length > 1) autoLinks.push({ reason: 'identical', ids });
    const auto = Duplicates.#groups(autoLinks, index, ctx, true);

    // Lo que ya se funde solo no se vuelve a proponer
    const inAuto = new Map(auto.flatMap((g, n) => g.ids.map(id => [id, n])));
    /** @type {Duplicates.Link[]} */
    const proposalLinks = [];
    /** @type {Map<string, string[]>} */
    const byName = new Map();
    /** @type {Map<string, string[]>} */
    const byValue = new Map();
    for (const entry of entries) {
      const name = Filter.words(ctx.shownName(entry)).join(' ');
      if (name) byName.set(name, [...(byName.get(name) ?? []), entry.id]);
      for (const value of new Set(Duplicates.#valuesOf(entry))) byValue.set(value, [...(byValue.get(value) ?? []), entry.id]);
    }
    const proposed = (/** @type {'sameName' | 'sameValue'} */ reason, /** @type {Map<string, string[]>} */ map) => {
      for (const [value, ids] of map) {
        // Los que ya son uno solo no son una propuesta entre ellos
        const kept = ids.filter((id, i) => !ids.slice(0, i).some(other => inAuto.has(id) && inAuto.get(other) === inAuto.get(id)));
        if (kept.length > 1) proposalLinks.push({ reason, ids: kept, value });
      }
    };
    proposed('sameName', byName);
    proposed('sameValue', byValue);
    return { auto, proposals: Duplicates.#groups(proposalLinks, index, ctx, false) };
  }

  /**
   * Funde cada grupo en el que se queda, con el `merge` de un editor de entradas (`EntryEditor.merge`: roles, fuentes, lo que le falte, lo que apuntaba al otro
   * pasa a apuntar a el y no quedan pertenencias repetidas).
   *
   * @param {{merge: (keepId: string, dropId: string) => Promise<any>}} editor El de la clase de las entradas
   * @param {Duplicates.Group[]} groups Lo que da `find` (`auto`), o lo que una persona ha aceptado de las propuestas
   * @returns {Promise<Duplicates.Merged[]>} Lo que se ha fundido, en el orden de los grupos
   */
  static async mergeAll(editor, groups) {
    /** @type {Duplicates.Merged[]} */
    const done = [];
    for (const group of groups) {
      const merged = [];
      for (const id of group.ids) {
        if (id === group.keep) continue;
        await editor.merge(group.keep, id);
        merged.push(id);
      }
      done.push({ reason: group.reason, keep: group.keep, merged, via: group.via });
    }
    return done;
  }

  /**
   * Las demas entradas por parecido a una: las mas parecidas primero y, a igual parecido, por orden alfabetico del nombre que se ve.
   *
   * @template {any} T
   * @param {T & {id: string}} entry La que se mira
   * @param {T[]} others
   * @param {{shown?: (entry: T) => string, similarity?: (a: string, b: string) => number}} [options] `shown`: el nombre de cada una (por defecto, `OrganizationsEntry.nameOf`);
   *   `similarity`: de 0 (nada) a mas (mas parecido) entre dos nombres; por defecto, la parte de palabras que comparten
   * @returns {T[]} Una copia, ordenada, sin la propia entrada
   */
  static rank(entry, others, { shown = e => OrganizationsEntry.nameOf(/** @type {any} */ (e)), similarity = Duplicates.sharedWords } = {}) {
    const mine = shown(entry);
    return others
      .filter(other => /** @type {any} */ (other).id !== entry.id)
      .map(other => ({ other, name: shown(other), score: similarity(mine, shown(other)) }))
      .sort((a, b) => b.score - a.score || Filter.words(a.name).join(' ').localeCompare(Filter.words(b.name).join(' '), 'es') || a.name.localeCompare(b.name, 'es'))
      .map(({ other }) => other);
  }

  /**
   * @param {string} a
   * @param {string} b
   * @returns {number} De 0 a 1: las palabras que comparten (sin mayusculas ni acentos) entre las que tienen entre las dos
   */
  static sharedWords(a, b) {
    const left = new Set(Filter.words(a));
    const right = new Set(Filter.words(b));
    const all = new Set([...left, ...right]);
    return all.size ? [...left].filter(word => right.has(word)).length / all.size : 0;
  }

  /**
   * Los grupos en los que esta una entrada, para distinguir dos que se llaman igual: el principal primero.
   *
   * @param {string} id
   * @param {any[]} entries Donde estan los grupos (todas las entradas)
   * @param {any[]} memberships
   * @param {(group: any) => string} [nameOf] Como se llama cada grupo; por defecto, `OrganizationsEntry.nameOf`
   * @returns {string[]} Sus nombres
   */
  static groupsOf(id, entries, memberships, nameOf = group => OrganizationsEntry.nameOf(group)) {
    const byId = new Map(entries.map(e => [e.id, e]));
    return Membership.inMember(memberships, id).filter(m => !Membership.isLoose(m)).map(m => byId.get(m.memberOf)).filter(Boolean)
      .map(nameOf).filter(Boolean);
  }

  /**
   * @param {any[]} entries
   * @param {any[]} memberships
   */
  static #context(entries, memberships) {
    const byId = new Map(entries.map(e => [e.id, e]));
    const principal = Membership.groupByMember(memberships);
    /** @type {Map<string, Set<string>>} */
    const signatures = new Map();
    /** @type {Map<string, number>} */
    const pointed = new Map();
    const add = (/** @type {string} */ id, /** @type {string} */ text) => {
      if (!signatures.has(id)) signatures.set(id, new Set());
      /** @type {Set<string>} */ (signatures.get(id)).add(text);
      pointed.set(id, (pointed.get(id) ?? 0) + 1);
    };
    for (const m of memberships) {
      add(m.member, `up\u0000${m.memberOf}\u0000${m.roleName ?? ''}`);
      add(m.memberOf, `down\u0000${m.member}\u0000${m.roleName ?? ''}`);
    }
    return {
      /** @param {string} id */
      signatureOf: id => [...(signatures.get(id) ?? [])].sort().join('\u0002'),
      /** @param {string} id */
      pointedAt: id => pointed.get(id) ?? 0,
      /** @param {any} entry */
      shownName: entry => OrganizationsEntry.nameOf(entry, byId.get(principal.get(entry.id) ?? '') ? OrganizationsEntry.nameOf(byId.get(principal.get(entry.id))) : undefined)
    };
  }

  /**
   * @param {Duplicates.Link[]} links
   * @param {Map<string, number>} index Donde esta cada id en la lista
   * @param {ReturnType<typeof Duplicates.#context>} ctx
   * @param {boolean} chooseKeep
   * @returns {Duplicates.Group[]} Las componentes conexas, por el orden de su primer id en la lista
   */
  static #groups(links, index, ctx, chooseKeep) {
    /** @type {Map<string, string>} */
    const parent = new Map();
    const root = (/** @type {string} */ id) => {
      if (!parent.has(id)) parent.set(id, id);
      while (parent.get(id) !== id) id = /** @type {string} */ (parent.get(id));
      return id;
    };
    for (const { ids } of links) for (const id of ids) parent.set(root(id), root(ids[0]));
    /** @type {Map<string, Duplicates.Link[]>} */
    const via = new Map();
    for (const link of links) via.set(root(link.ids[0]), [...(via.get(root(link.ids[0])) ?? []), link]);
    /** @type {Map<string, string[]>} */
    const members = new Map();
    for (const id of parent.keys()) members.set(root(id), [...(members.get(root(id)) ?? []), id]);

    return [...members.entries()].map(([top, ids]) => {
      ids.sort((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0));
      const reasons = [...new Set((via.get(top) ?? []).map(l => l.reason))];
      const keep = chooseKeep ? ids.reduce((best, id) => (ctx.pointedAt(id) > ctx.pointedAt(best) ? id : best)) : ids[0];
      return { reason: reasons[0], reasons, ids, keep, via: via.get(top) ?? [] };
    }).sort((a, b) => (index.get(a.ids[0]) ?? 0) - (index.get(b.ids[0]) ?? 0));
  }

  /** @param {any} entry @returns {Record<string, any>} Lo suyo sin el id */
  static #fieldsOf(entry) {
    const { id, ...rest } = entry;
    return rest;
  }

  /**
   * @param {any} value
   * @returns {string} Un json con las claves ordenadas, y los roles tambien: lo mismo en otro orden es lo mismo
   */
  static #canonical(value) {
    return JSON.stringify(value, (key, item) => {
      if (key === 'roles' && Array.isArray(item)) return [...item].sort();
      return item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item;
    });
  }

  /** @param {any} entry @returns {string[]} Sus correos y telefonos, para compararlos: los correos sin mayusculas y los telefonos solo con cifras (seis o mas) */
  static #valuesOf(entry) {
    const mails = (entry.email ?? []).map((/** @type {any} */ item) => String(item?.value ?? '').trim().toLowerCase()).filter(Boolean).map((/** @type {string} */ v) => `mail:${v}`);
    const phones = (entry.telephone ?? []).map((/** @type {any} */ item) => String(item?.value ?? '').replace(/\D/g, '')).filter((/** @type {string} */ v) => v.length >= 6).map((/** @type {string} */ v) => `tel:${v}`);
    return [...mails, ...phones];
  }
}

/**
 * @typedef {object} Duplicates.Link Por que unos ids van juntos
 * @property {'sameSource' | 'identical' | 'sameName' | 'sameValue'} reason
 * @property {string[]} ids
 * @property {string} [provider] Con `sameSource`, el proveedor que los une
 * @property {string} [ref] Y su id
 * @property {string} [value] Con `sameName` y `sameValue`, lo que comparten
 */

/**
 * @typedef {object} Duplicates.Group Unas entradas que son una
 * @property {'sameSource' | 'identical' | 'sameName' | 'sameValue'} reason La primera razon que las junta
 * @property {string[]} reasons Todas, si las junta mas de una
 * @property {string[]} ids Por el orden de la lista
 * @property {string} keep El que se queda al fundirlas
 * @property {Duplicates.Link[]} via Cada razon con lo que la causa: el proveedor y el id de una fuente en comun
 */

/**
 * @typedef {object} Duplicates.Found
 * @property {Duplicates.Group[]} auto Las que se funden solas (`sameSource`, `identical`)
 * @property {Duplicates.Group[]} proposals Las que solo se proponen (`sameName`, `sameValue`): `keep` es la primera de la lista, y quien decide puede elegir otra
 */

/**
 * @typedef {object} Duplicates.Merged
 * @property {string} reason
 * @property {string} keep
 * @property {string[]} merged Los que se han ido a `keep`
 * @property {Duplicates.Link[]} via
 */
