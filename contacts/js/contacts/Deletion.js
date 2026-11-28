// @ts-check

import { OrganizationsEntry } from './OrganizationsEntry.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
import { StoreWrite } from 'pimpinela-core/StoreWrite.js';
/** @import { MasterEditor } from './MasterEditor.js' */
/** @import { References } from './References.js' */

/**
 * What goes away on deleting an entry, according to the application's policy (`DeletionPolicy`): what it has inside by memberships, which stays, which goes too, what
 * prevents deleting it and what awaits a decision. It only reads: `plan` changes nothing, and `removeRelations` removes the memberships of what goes. What names an entry
 * from outside the memberships (matches, files) is still up to `References`.
 *
 * What is taken along by `cascade` or `ask` is looked for from the entry inwards, and an entry only goes if everything that has it inside in a way that
 * takes it along (another `cascade` or `ask` relation) goes too: with a cycle, all go or none. Those that stay, and why, come out in `detached`.
 */
export class Deletion {
  /** @type {MasterEditor.Repo} */
  repo;

  /** @type {References} */
  references;

  /**
   * @param {MasterEditor.Repo} repo
   * @param {References} references Its links from outside the memberships and its policy (`policy`)
   */
  constructor(repo, references) {
    this.repo = repo;
    this.references = references;
  }

  /**
   * @param {{memberOf: string, member: string}[]} rows
   * @param {'memberOf' | 'member'} key
   * @returns {Map<string, any[]>}
   */
  static #by(rows, key) {
    /** @type {Map<string, any[]>} */
    const map = new Map();
    for (const row of rows) map.set(row[key], [...(map.get(row[key]) ?? []), row]);
    return map;
  }

  /**
   * El plan de un borrado.
   *
   * @param {string} kind The kind it is deleted through
   * @param {string} id
   * @param {Record<string, boolean>} [decisions] By id, what has been decided of what is asked (`ask`) or confirmed one by one (`each`): `false`
   *   leaves it, `true` deletes it. What is asked and has no decision stays, and comes out in `pending`
   * @returns {Promise<Deletion.Plan>}
   */
  async plan(kind, id, decisions = {}) {
    const { repo, references } = this;
    const policy = references.policy;
    /** @type {Map<string, any>} */
    const entries = new Map((await StoreQuery.all(repo.storeOf('entries'))).map((/** @type {any} */ e) => [e.id, e]));
    const rows = await StoreQuery.all(repo.storeOf('memberships'));
    const inside = Deletion.#by(rows, 'memberOf');
    const placed = Deletion.#by(rows, 'member');
    const kindsOf = (/** @type {string} */ each) => entries.has(each) ? OrganizationsEntry.kindsOf(entries.get(each)) : [];
    const fromKinds = (/** @type {string} */ each) => each === id ? [kind] : kindsOf(each);
    const ruleOf = (/** @type {string} */ container, /** @type {any} */ row) => policy.rule(fromKinds(container), kindsOf(row.member), row.roleName);
    const owns = (/** @type {{contents?: string}} */ rule) => rule.contents === 'cascade' || rule.contents === 'ask';
    const known = (/** @type {string} */ each) => entries.has(each);

    // What could go: what hangs from the entry through relations that take it along, and of that the same
    /** @type {Map<string, {rule: ReturnType<typeof policy.rule>, parent: string, depth: number}>} */
    const reached = new Map();
    for (const queue = [{ each: id, depth: 0 }]; queue.length;) {
      const { each, depth } = /** @type {{each: string, depth: number}} */ (queue.shift());
      for (const row of inside.get(each) ?? []) {
        const rule = ruleOf(each, row);
        if (!known(row.member) || row.member === id || reached.has(row.member) || !owns(rule)) continue;
        reached.set(row.member, { rule, parent: each, depth: depth + 1 });
        queue.push({ each: row.member, depth: depth + 1 });
      }
    }

    /** @param {string} each @returns {{kind: string, id: string}[]} What of it is deleted: its kind, or those its rule names */
    const itemsOf = each => {
      if (each === id) return [{ kind, id }];
      const to = /** @type {any} */ (reached.get(each)).rule.to;
      const kinds = kindsOf(each).filter(k => to ? to.includes(k) : OrganizationsEntry.ROLES[k]);
      return kinds.map(k => ({ kind: k, id: each }));
    };

    /**
     * @param {string} each
     * @param {Set<string>} going
     * @param {Set<string>} skip The files that go with what goes
     * @returns {Promise<string | undefined>} Why it does not go, if it does not go
     */
    const staysBecause = async (each, going, skip) => {
      const { rule } = /** @type {any} */ (reached.get(each));
      const entry = entries.get(each);
      const pinned = OrganizationsEntry.isPinned(entry);
      const kept = Boolean(rule.keep?.(entry));
      const decided = decisions[each];
      if (placed.get(each)?.some(row => known(row.memberOf) && !going.has(row.memberOf) && owns(ruleOf(row.memberOf, row)))) return 'owned';
      if (decided === false) return 'declined';
      if (pinned && rule.pinned === 'survives') return 'pinned';
      if (kept && rule.kept === 'survives') return 'kept';
      if (inside.get(each)?.some(row => known(row.member) && !going.has(row.member) && ruleOf(each, row).contents === 'block')) return 'contents';
      if (placed.get(each)?.some(row => known(row.memberOf) && !going.has(row.memberOf) && ruleOf(row.memberOf, row).within === 'block')) return 'within';
      for (const item of itemsOf(each)) if ((await references.count(repo, item.kind, each, skip)).length) return 'referenced';
      if (decided === undefined) {
        if (rule.contents === 'ask') return 'ask';
        if (pinned && rule.pinned === 'ask') return 'askPinned';
        if (kept && rule.kept === 'ask') return 'askKept';
      }
      return undefined;
    };

    /** @param {Set<string>} going @returns {Promise<Set<string>>} */
    const filesOf = async going => new Set((await references.files(repo, [...going].flatMap(itemsOf))).map(f => f.name));

    // It starts from everything that could go going, and what stays is removed from it, until nothing changes: that way a cycle does not get stuck
    const going = new Set([id, ...reached.keys()]);
    let skip = await filesOf(going);
    for (let changed = true; changed;) {
      changed = false;
      skip = await filesOf(going);
      for (const each of [...going]) {
        if (each === id || !await staysBecause(each, going, skip)) continue;
        going.delete(each);
        changed = true;
      }
    }

    /** @type {Map<string, string>} */
    const stays = new Map();
    for (const each of reached.keys()) if (!going.has(each)) stays.set(each, await staysBecause(each, going, skip) ?? 'owned');

    /** @type {Deletion.Blocked[]} */
    const blocked = [];
    const block = (/** @type {string} */ reason, /** @type {string} */ one, /** @type {string} */ many) => {
      const found = blocked.find(b => b.reason === reason);
      if (found) found.count++; else blocked.push({ reason, count: 1, one, many });
    };
    const relation = policy.relation;
    const root = entries.get(id);
    if (root && policy.pinnedSelf === 'protect' && OrganizationsEntry.isPinned(root)) block('pinnedSelf', 'entrada con chincheta (quitala antes)', 'entradas con chincheta');
    for (const row of inside.get(id) ?? []) {
      if (known(row.member) && !going.has(row.member) && ruleOf(id, row).contents === 'block') block('contents', relation.one, relation.many);
    }
    for (const row of placed.get(id) ?? []) {
      if (known(row.memberOf) && !going.has(row.memberOf) && ruleOf(row.memberOf, row).within === 'block') block('within', relation.one, relation.many);
    }
    for (const each of going) {
      const { rule } = reached.get(each) ?? {};
      if (!rule) continue;
      if (OrganizationsEntry.isPinned(entries.get(each)) && rule.pinned === 'blocks') block('pinned', 'entrada con chincheta', 'entradas con chincheta');
      if (rule.keep?.(entries.get(each)) && rule.kept === 'blocks') block('kept', 'entrada que se queda', 'entradas que se quedan');
    }

    const nameOf = (/** @type {string} */ each) => entries.get(each)?.name;
    const asked = { ask: 'ask', askPinned: 'pinned', askKept: 'kept' };
    /** @type {Deletion.Pending[]} */
    const pending = [...stays].filter(([, why]) => why in asked).map(([each, why]) => ({
      kind: itemsOf(each)[0]?.kind ?? kind, id: each, name: nameOf(each), from: /** @type {any} */ (reached.get(each)).parent, why: /** @type {Deletion.Pending['why']} */ (asked[/** @type {keyof typeof asked} */ (why)])
    }));

    /** @type {Deletion.Detached[]} */
    const detached = [];
    for (const row of rows) {
      if (!going.has(row.memberOf) || going.has(row.member) || !known(row.member)) continue;
      if (detached.some(d => d.id === row.member && d.from === row.memberOf)) continue;
      detached.push({ kind: kindsOf(row.member)[0] ?? kind, id: row.member, name: nameOf(row.member), from: row.memberOf, why: stays.get(row.member) ?? 'detach' });
    }

    /** @type {Deletion.Item[]} */
    const goes = [...going].flatMap(each => itemsOf(each).map(item => ({ ...item, name: nameOf(each), depth: reached.get(each)?.depth ?? 0 })))
      .sort((a, b) => b.depth - a.depth);
    const files = await references.files(repo, goes);
    const ids = new Set(goes.map(g => g.id));
    const askEach = [...going].some(g => g !== id && reached.get(g)?.rule.confirm === 'each');

    return {
      root: { kind, id },
      confirm: policy.confirm === 'each' || askEach ? 'each' : 'once',
      goes, detached, blocked, pending, files,
      relations: rows.filter(row => ids.has(row.member) || ids.has(row.memberOf)).length
    };
  }

  /**
   * Removes the memberships of what goes, those of both directions, at once.
   *
   * @param {Deletion.Plan} plan
   * @param {Record<string, any> & {files: string[]}} summary Adds what it removes to `memberships`
   */
  async removeRelations(plan, summary) {
    const ids = new Set(plan.goes.map(g => g.id));
    let removed = 0;
    await StoreWrite.change(this.repo.storeOf('memberships'), rows => {
      const kept = rows.filter((/** @type {any} */ row) => !ids.has(row.member) && !ids.has(row.memberOf));
      removed = rows.length - kept.length;
      return kept;
    });
    if (removed) summary.memberships = (summary.memberships ?? 0) + removed;
  }

  /**
   * What goes with the entry, counted to say it beforehand: what is inside by kind and the files, from top to bottom.
   *
   * @param {Deletion.Plan} plan
   * @returns {{count: number, one: string, many: string}[]}
   */
  carried(plan) {
    const policy = this.references.policy;
    /** @type {Map<string, {count: number, one: string, many: string}>} */
    const counts = new Map();
    const add = (/** @type {string} */ one, /** @type {string} */ many) => {
      const known = counts.get(one) ?? { count: 0, one, many };
      known.count++;
      counts.set(one, known);
    };
    const depths = [...new Set(plan.goes.map(g => g.depth))].sort((a, b) => a - b);
    for (const depth of depths) {
      const level = plan.goes.filter(g => g.depth === depth);
      if (depth > 0) for (const g of level.filter((item, i) => level.findIndex(other => other.id === item.id) === i)) add(policy.label(g.kind).one, policy.label(g.kind).many);
      for (const file of plan.files.filter(f => level.some(g => g.id === f.of.id && g.kind === f.of.kind))) add(file.link.one, file.link.many);
    }
    return [...counts.values()];
  }
}

/**
 * @typedef {object} Deletion.Item An entry that goes
 * @property {string} kind
 * @property {string} id
 * @property {string} [name]
 * @property {number} depth How many relations away from the one being deleted: 0 is it
 */

/**
 * @typedef {object} Deletion.Detached An entry that was inside what goes and stays
 * @property {string} kind
 * @property {string} id
 * @property {string} [name]
 * @property {string} from What it is let go of
 * @property {string} why `detach` (its relation says so), or why it escapes a cascade: `owned` (it is also in something else that stays), `pinned`, `kept`,
 *   `contents` (it has something inside that prevents deleting it), `within`, `referenced` (something outside names it), `declined` (it was decided no), `ask`, `askPinned`, `askKept` (undecided)
 */

/**
 * @typedef {object} Deletion.Blocked What prevents deleting
 * @property {string} reason `contents`, `within`, `pinned`, `kept` o `pinnedSelf`
 * @property {number} count
 * @property {string} one
 * @property {string} many
 */

/**
 * @typedef {object} Deletion.Pending An entry that awaits a decision
 * @property {string} kind
 * @property {string} id
 * @property {string} [name]
 * @property {string} from What it hangs from
 * @property {'ask' | 'pinned' | 'kept'} why By the rule (`contents: 'ask'`), because it has a pin (`pinned: 'ask'`) or because the application keeps it (`kept: 'ask'`)
 */

/**
 * @typedef {object} Deletion.Plan Everything needed to confirm a deletion
 * @property {{kind: string, id: string}} root
 * @property {'once' | 'each'} confirm One confirmation with the summary, or one for each of the entries that go (`goes`)
 * @property {Deletion.Item[]} goes What goes, the lowest first and the entry last
 * @property {Deletion.Detached[]} detached What was inside and stays
 * @property {Deletion.Blocked[]} blocked What prevents deleting; empty, it can be
 * @property {Deletion.Pending[]} pending What has to be decided before deleting; the plan is requested again with `decisions`. Undecided, it stays
 * @property {{link: References.Link, name: string, of: {kind: string, id: string}}[]} files The files that go with it
 * @property {number} relations The memberships that are removed
 */
