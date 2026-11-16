// @ts-check

import { Membership } from './Membership.js';
import { MasterEditor } from './MasterEditor.js';
import { StoreQuery } from './StoreQuery.js';
import { StoreWrite } from './StoreWrite.js';

/**
 * Las pertenencias: apuntar que una persona esta en una organizacion o en un equipo y con que rol, cambiarlo o quitarlo. Ver `MasterEditor`. Una pertenencia no viene de ningun proveedor: no lleva fuentes.
 */
export class MembershipEditor extends MasterEditor {
  /** Lo que se elige sin decir nada: personas en organizaciones y equipos, sin clases que esten en un solo sitio */
  static DEFAULTS = { members: ['persons'], groups: ['organizations', 'teams'], single: /** @type {string[]} */ ([]) };

  /** @type {string[]} Las clases que pueden ser miembros */
  #members;

  /** @type {string[]} Las clases a las que se puede pertenecer */
  #groups;

  /** @type {string[]} Las clases cuyos miembros estan en un sitio: entrar en otro es salir de donde estaba */
  #single;

  /**
   * @param {MasterEditor.Stores} repo
   * @param {() => string} [newId]
   * @param {{members?: string[], groups?: string[], single?: string[]}} [options] Por defecto, personas en organizaciones y equipos. `single`: las clases que estan en un solo sitio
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
    // Estar en un solo sitio no quita aquello en lo que participa
    if (!Membership.isLoose(made) && await this.#exists(this.#single, made.member)) {
      await StoreWrite.change(this.repo.storeOf(this.kind), memberships => memberships.filter(m => m.member !== made.member || m.id === made.id || Membership.isLoose(m)));
    }
    return made;
  }

  /**
   * @param {string[]} ids Ya en su orden: el primero es el principal
   * @param {'member' | 'memberOf'} among Entre los miembros de un grupo o entre los grupos de un miembro (`Membership.reordered`)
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
    // Los grupos de un grupo no pueden dar la vuelta hasta el: estar en lo que cuelga de uno es estar debajo
    if (!Membership.isLoose(entry) && Membership.reach((await StoreQuery.list(this.repo.storeOf(this.kind))).filter(m => m.id !== entry.id), entry.memberOf, 'up').has(entry.member)) {
      throw new Error('Un grupo no puede estar dentro de lo que cuelga de él');
    }
    // En su grupo entra el ultimo
    if (options.creating) entry.position = Membership.nextPosition(await StoreQuery.list(this.repo.storeOf(this.kind), { filter: { memberOf: entry.memberOf } }), entry.memberOf);
  }
}
