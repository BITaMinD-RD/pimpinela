// @ts-check

import { OrganizationsEntry } from './OrganizationsEntry.js';
import { StoreQuery } from './StoreQuery.js';
import { StoreWrite } from './StoreWrite.js';
/** @import { MasterEditor } from './MasterEditor.js' */
/** @import { References } from './References.js' */

/**
 * Lo que se va al borrar una entrada, segun la politica de la aplicacion (`DeletionPolicy`): lo que tiene dentro por pertenencias, que se queda, que se va tambien, que
 * impide borrarla y que espera una decision. Solo lee: `plan` no cambia nada, y `removeRelations` quita las pertenencias de lo que se va. Lo que nombra una entrada
 * desde fuera de las pertenencias (partidos, ficheros) sigue siendo de `References`.
 *
 * Lo que se lleva por `cascade` o `ask` se busca desde la entrada hacia dentro, y una entrada solo se va si todo lo que la tiene dentro de modo que la
 * lleve consigo (otra relacion `cascade` o `ask`) se va tambien: con un ciclo, se van todas o ninguna. Las que se quedan, y por que, salen en `detached`.
 */
export class Deletion {
  /** @type {MasterEditor.Repo} */
  repo;

  /** @type {References} */
  references;

  /**
   * @param {MasterEditor.Repo} repo
   * @param {References} references Sus enlaces de fuera de las pertenencias y su politica (`policy`)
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
   * @param {string} kind La clase por la que se borra
   * @param {string} id
   * @param {Record<string, boolean>} [decisions] Por id, lo que se ha decidido de lo que se pregunta (`ask`) o de lo que se confirma una por una (`each`): `false`
   *   lo deja, `true` lo borra. Lo que se pregunta y no tiene decision se queda, y sale en `pending`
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

    // Lo que podria irse: lo que cuelga de la entrada por relaciones que se lo llevan, y de eso lo mismo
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

    /** @param {string} each @returns {{kind: string, id: string}[]} Lo que se borra de ella: su clase, o las que su regla nombra */
    const itemsOf = each => {
      if (each === id) return [{ kind, id }];
      const to = /** @type {any} */ (reached.get(each)).rule.to;
      const kinds = kindsOf(each).filter(k => to ? to.includes(k) : OrganizationsEntry.ROLES[k]);
      return kinds.map(k => ({ kind: k, id: each }));
    };

    /**
     * @param {string} each
     * @param {Set<string>} going
     * @param {Set<string>} skip Los ficheros que se van con lo que se va
     * @returns {Promise<string | undefined>} Por que no se va, si no se va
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

    // Se parte de que se va todo lo que podria irse y se va quitando lo que se queda, hasta que nada cambia: asi un ciclo no se atasca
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
   * Quita las pertenencias de lo que se va, las de los dos sentidos, de una vez.
   *
   * @param {Deletion.Plan} plan
   * @param {Record<string, any> & {files: string[]}} summary Suma lo que quita a `memberships`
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
   * Lo que se va con la entrada, contado para decirlo antes: lo de dentro por clase y los ficheros, de arriba abajo.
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
 * @typedef {object} Deletion.Item Una entrada que se va
 * @property {string} kind
 * @property {string} id
 * @property {string} [name]
 * @property {number} depth A cuantas relaciones esta de la que se borra: 0 es ella
 */

/**
 * @typedef {object} Deletion.Detached Una entrada que estaba dentro de lo que se va y se queda
 * @property {string} kind
 * @property {string} id
 * @property {string} [name]
 * @property {string} from De que se suelta
 * @property {string} why `detach` (su relacion lo dice), o por que se libra de una cascada: `owned` (esta tambien en otra cosa que se queda), `pinned`, `kept`,
 *   `contents` (tiene algo dentro que impide borrarla), `within`, `referenced` (algo de fuera la nombra), `declined` (se decidio que no), `ask`, `askPinned`, `askKept` (sin decidir)
 */

/**
 * @typedef {object} Deletion.Blocked Lo que impide borrar
 * @property {string} reason `contents`, `within`, `pinned`, `kept` o `pinnedSelf`
 * @property {number} count
 * @property {string} one
 * @property {string} many
 */

/**
 * @typedef {object} Deletion.Pending Una entrada que espera una decision
 * @property {string} kind
 * @property {string} id
 * @property {string} [name]
 * @property {string} from De que cuelga
 * @property {'ask' | 'pinned' | 'kept'} why Por la regla (`contents: 'ask'`), porque tiene chincheta (`pinned: 'ask'`) o porque la aplicacion la guarda (`kept: 'ask'`)
 */

/**
 * @typedef {object} Deletion.Plan Todo lo que hace falta para confirmar un borrado
 * @property {{kind: string, id: string}} root
 * @property {'once' | 'each'} confirm Una confirmacion con el resumen, o una por una de las entradas que se van (`goes`)
 * @property {Deletion.Item[]} goes Lo que se va, lo de mas abajo primero y la entrada al final
 * @property {Deletion.Detached[]} detached Lo que estaba dentro y se queda
 * @property {Deletion.Blocked[]} blocked Lo que impide borrar; vacio, se puede
 * @property {Deletion.Pending[]} pending Lo que hay que decidir antes de borrar; se vuelve a pedir el plan con `decisions`. Sin decidir, se queda
 * @property {{link: References.Link, name: string, of: {kind: string, id: string}}[]} files Los ficheros que se van con ello
 * @property {number} relations Las pertenencias que se quitan
 */
