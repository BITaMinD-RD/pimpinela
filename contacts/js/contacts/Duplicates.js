// @ts-check

import { Filter } from 'pimpinela-core/Filter.js';
import { Membership } from './Membership.js';
import { OrganizationsEntry } from './OrganizationsEntry.js';

/**
 * Finding repeated entries, to merge them with the editor (`merge`). It is a plugin: it does not change the contract, it only reads a list of entries and their
 * memberships and proposes. It neither reads nor writes any store and knows nothing about screens.
 *
 * **Two things merge by themselves** (`find().auto`), and only two:
 * - `sameSource`: they share a source with the same `provider` and the same `ref`. It is the same thing whatever it is called; sources without `ref` (`survey`) do not count.
 * - `identical`: the same fields (everything but the `id`) **and** the same memberships: the same groups with the same role (`roleName`) and the same members with
 *   theirs, compared as sets. Their id, their `pref` and their `position` do not count: they are the order, not what they say.
 *
 * **Everything else is only proposed** (`find().proposals`) and a person decides: the same name (`sameName`, with the name that shows, the parent's included) or the
 * same phone or email (`sameValue`). The same name is never enough: two teams «B» of different clubs are different things, and that is why they do not merge by themselves.
 *
 * The groups are transitive: if A and B share a source and B and C another, the three are one. From each group the one that stays (`keep`) is the one with the most memberships
 * pointing at it (its own and those of its members), which is the one that breaks the most things if it goes; on a tie, the first of the list, which is the oldest
 * (entries carry no date and stores append at the end). The others are merged into it with `mergeAll`.
 *
 * The similarity between entries (`rank`) uses only this library's normalization (`Filter.words`); whoever wants a more tolerant one (spelling mistakes) gives it
 * their own `similarity` function.
 */
export class Duplicates {
  /**
   * @param {any[]} entries Of one kind (`persons`, `teams`): compared within it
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

    // What already merges by itself is not proposed again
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
        // Those that are already one are not a proposal among themselves
        const kept = ids.filter((id, i) => !ids.slice(0, i).some(other => inAuto.has(id) && inAuto.get(other) === inAuto.get(id)));
        if (kept.length > 1) proposalLinks.push({ reason, ids: kept, value });
      }
    };
    proposed('sameName', byName);
    proposed('sameValue', byValue);
    return { auto, proposals: Duplicates.#groups(proposalLinks, index, ctx, false) };
  }

  /**
   * Merges each group into the one that stays, with the `merge` of an entry editor (`EntryEditor.merge`: roles, sources, what it lacks, what pointed to the other
   * now points to it and no repeated memberships remain).
   *
   * @param {{merge: (keepId: string, dropId: string) => Promise<any>}} editor That of the kind of the entries
   * @param {Duplicates.Group[]} groups What `find` gives (`auto`), or what a person has accepted of the proposals
   * @returns {Promise<Duplicates.Merged[]>} What has been merged, in the order of the groups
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
   * The other entries by similarity to one: the most similar first and, on equal similarity, in alphabetical order of the name that shows.
   *
   * @template {any} T
   * @param {T & {id: string}} entry The one looked at
   * @param {T[]} others
   * @param {{shown?: (entry: T) => string, similarity?: (a: string, b: string) => number}} [options] `shown`: the name of each one (by default, `OrganizationsEntry.nameOf`);
   *   `similarity`: from 0 (nothing) up (more similar) between two names; by default, the share of words they have in common
   * @returns {T[]} A copy, sorted, without the entry itself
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
   * @returns {number} From 0 to 1: the words they share (ignoring case and accents) among those the two have between them
   */
  static sharedWords(a, b) {
    const left = new Set(Filter.words(a));
    const right = new Set(Filter.words(b));
    const all = new Set([...left, ...right]);
    return all.size ? [...left].filter(word => right.has(word)).length / all.size : 0;
  }

  /**
   * The groups an entry is in, to tell apart two with the same name: the main one first.
   *
   * @param {string} id
   * @param {any[]} entries Where the groups are (all the entries)
   * @param {any[]} memberships
   * @param {(group: any) => string} [nameOf] What each group is called; by default, `OrganizationsEntry.nameOf`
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
   * @param {Map<string, number>} index Where each id is in the list
   * @param {ReturnType<typeof Duplicates.#context>} ctx
   * @param {boolean} chooseKeep
   * @returns {Duplicates.Group[]} The connected components, in the order of their first id in the list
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

  /** @param {any} entry @returns {Record<string, any>} What is its own, without the id */
  static #fieldsOf(entry) {
    const { id, ...rest } = entry;
    return rest;
  }

  /**
   * @param {any} value
   * @returns {string} A json with the keys sorted, and the roles too: the same in another order is the same
   */
  static #canonical(value) {
    return JSON.stringify(value, (key, item) => {
      if (key === 'roles' && Array.isArray(item)) return [...item].sort();
      return item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item;
    });
  }

  /** @param {any} entry @returns {string[]} Its emails and phones, to compare them: emails without capitals and phones only with digits (six or more) */
  static #valuesOf(entry) {
    const mails = (entry.email ?? []).map((/** @type {any} */ item) => String(item?.value ?? '').trim().toLowerCase()).filter(Boolean).map((/** @type {string} */ v) => `mail:${v}`);
    const phones = (entry.telephone ?? []).map((/** @type {any} */ item) => String(item?.value ?? '').replace(/\D/g, '')).filter((/** @type {string} */ v) => v.length >= 6).map((/** @type {string} */ v) => `tel:${v}`);
    return [...mails, ...phones];
  }
}

/**
 * @typedef {object} Duplicates.Link Why some ids go together
 * @property {'sameSource' | 'identical' | 'sameName' | 'sameValue'} reason
 * @property {string[]} ids
 * @property {string} [provider] With `sameSource`, the provider that joins them
 * @property {string} [ref] And its id
 * @property {string} [value] With `sameName` and `sameValue`, what they share
 */

/**
 * @typedef {object} Duplicates.Group Some entries that are one
 * @property {'sameSource' | 'identical' | 'sameName' | 'sameValue'} reason The first reason that joins them
 * @property {string[]} reasons All of them, if more than one joins them
 * @property {string[]} ids In the order of the list
 * @property {string} keep The one that stays on merging them
 * @property {Duplicates.Link[]} via Each reason with what causes it: the provider and the id of a source in common
 */

/**
 * @typedef {object} Duplicates.Found
 * @property {Duplicates.Group[]} auto Those that merge by themselves (`sameSource`, `identical`)
 * @property {Duplicates.Group[]} proposals Those that are only proposed (`sameName`, `sameValue`): `keep` is the first of the list, and whoever decides can choose another
 */

/**
 * @typedef {object} Duplicates.Merged
 * @property {string} reason
 * @property {string} keep
 * @property {string[]} merged Those that went to `keep`
 * @property {Duplicates.Link[]} via
 */
