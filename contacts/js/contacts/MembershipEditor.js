// @ts-check

import { Membership } from './Membership.js';
import { MasterEditor } from './MasterEditor.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
import { StoreWrite } from 'pimpinela-core/StoreWrite.js';

/**
 * The memberships: note that a person is in an organization or a team and with what role, change it or remove it. See `MasterEditor`. A membership does not come from any provider: it carries no sources.
 */
export class MembershipEditor extends MasterEditor {
  /** What is chosen without saying anything: people in organizations and teams, without kinds that are in a single place */
  static DEFAULTS = { members: ['persons'], groups: ['organizations', 'teams'], single: /** @type {string[]} */ ([]) };

  /** @type {string[]} The kinds that can be members */
  #members;

  /** @type {string[]} The kinds that can be belonged to */
  #groups;

  /** @type {string[]} The kinds whose members are in a single place: entering another is leaving where it was */
  #single;

  /**
   * @param {MasterEditor.Stores} repo
   * @param {() => string} [newId]
   * @param {{members?: string[], groups?: string[], single?: string[]}} [options] By default, people in organizations and teams. `single`: the kinds that are in a single place
   */
  constructor(repo, newId = MasterEditor.randomId, options = {}) {
    super(repo, 'memberships', { texts: ['roleName'], sources: false, newId });
    const { members, groups, single } = { ...MembershipEditor.DEFAULTS, ...options };
    this.#members = members;
    this.#groups = groups;
    this.#single = single;
  }

  /**
   * @param {MasterEditor.Values} values
   * @returns {Promise<any>}
   */
  async create(values) {
    const made = await super.create(values);
    // Being in a single place does not remove what it takes part in
    if (!Membership.isLoose(made) && await this.#exists(this.#single, made.member)) {
      await StoreWrite.change(this.repo.storeOf(this.kind), memberships => memberships.filter(m => m.member !== made.member || m.id === made.id || Membership.isLoose(m)));
    }
    return made;
  }

  /**
   * @param {string[]} ids Already in their order: the first one is the main one
   * @param {'member' | 'memberOf'} among Among the members of a group or among the groups of a member (`Membership.reordered`)
   */
  async reorder(ids, among) {
    await StoreWrite.change(this.repo.storeOf(this.kind), memberships => Membership.reordered(memberships, ids, among));
  }

  /** @param {string[]} kinds @param {string} id @returns {Promise<boolean>} */
  async #exists(kinds, id) {
    return (await Promise.all(kinds.map(kind => StoreQuery.one(this.repo.storeOf(kind), id)))).some(Boolean);
  }

  /**
   * @param {Record<string, any>} entry
   * @param {Record<string, any>} values `member`, `memberOf`
   * @param {{creating?: boolean}} [options]
   */
  async applyOwn(entry, values, options = {}) {
    if (options.creating || 'member' in values) {
      if (!await this.#exists(this.#members, values.member)) throw new Error('Falta la persona');
      entry.member = values.member;
    }
    if (options.creating || 'memberOf' in values) {
      if (!await this.#exists(this.#groups, values.memberOf)) throw new Error('Falta la organizacion o el equipo');
      entry.memberOf = values.memberOf;
    }
    if (entry.member === entry.memberOf) throw new Error('Nada pertenece a sí mismo');
    // The groups of a group cannot loop back to it: being in what hangs from one is being below it
    if (!Membership.isLoose(entry) && Membership.reach((await StoreQuery.list(this.repo.storeOf(this.kind))).filter(m => m.id !== entry.id), entry.memberOf, 'up').has(entry.member)) {
      throw new Error('Un grupo no puede estar dentro de lo que cuelga de él');
    }
    // It enters its group last
    if (options.creating) entry.position = Membership.nextPosition(await StoreQuery.list(this.repo.storeOf(this.kind), { filter: { memberOf: entry.memberOf } }), entry.memberOf);
  }
}
