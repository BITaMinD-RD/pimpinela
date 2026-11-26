// @ts-check

/**
 * That a person is part of an organization or a team, and with what role: a singer, a treasurer, a project lead. The role is
 * a text set by whoever uses it: this library knows nothing about sport or businesses. Whoever has two roles in the same place has two memberships.
 *
 * The fields are named as in schema.org (`member`, `memberOf`, `roleName`, `position`); the class is not, because there it is `OrganizationRole`.
 *
 * Each membership is stored once, from the member to its group, and both directions are read from there. There are two orders: that of the groups of a member is that of
 * their `pref` (1 is the main one: Pepito, in Tomasa before his association; as in vCard and JSContact), and that of the members of a group is `position`
 * (the main site is 1). Those without `pref` go after those that have it, and among themselves as they are in the list (`inMember`). An addition goes at the
 * end, a removal leaves a gap that does no harm and reordering numbers the group again. Neither depends on where each one is in the list.
 *
 * There are roles that do not say where a member is but what it takes part in (a company in a consortium, `addLooseRole`): those memberships do not count
 * for its main one nor for being in a single place.
 */
export class Membership {
  /** @type {Set<string>} */
  static #looseRoles = new Set();

  /**
   * A role that does not say where its member is, from whoever uses the library.
   *
   * @param {string} role
   */
  static addLooseRole(role) {
    Membership.#looseRoles.add(role);
  }

  /**
   * @param {{roleName?: string}} membership
   * @returns {boolean} Whether it says what it takes part in and not where it is
   */
  static isLoose(membership) {
    return membership.roleName !== undefined && Membership.#looseRoles.has(membership.roleName);
  }

  /** @type {string} */
  id;

  /** The id of the person */
  /** @type {string} */
  member;

  /** The id of the organization or the team */
  /** @type {string} */
  memberOf;

  /** @type {string | undefined} */
  roleName;

  /** Its place among the members of the group: 1 is the main one. Without it, after those that have it
   * @type {number | undefined} */
  position;

  /** Its place among the groups of its member: 1 is the main one. Without it, after those that have it
   * @type {number | undefined} */
  pref;

  /** @param {{id: string, member: string, memberOf: string, roleName?: string, position?: number, pref?: number}} datos */
  constructor({ id, member, memberOf, roleName, position, pref }) {
    this.id = id;
    this.member = member;
    this.memberOf = memberOf;
    this.roleName = roleName;
    this.position = position;
    this.pref = pref;
  }

  /**
   * @param {{member: string, memberOf: string, roleName?: string, pref?: number}[]} memberships
   * @returns {Map<string, string>} Where each member is: a team, in its organization. Whoever is in several places, in the main one, which is the first
   *   of theirs (`inMember`) (like the first site): Pepito, in Tomasa even if he is also in an association. In what it only takes part in it is not (`isLoose`)
   */
  static groupByMember(memberships) {
    /** @type {Map<string, string>} */
    const groups = new Map();
    for (const m of Membership.#byPref(memberships)) if (!groups.has(m.member) && !Membership.isLoose(m)) groups.set(m.member, m.memberOf);
    return groups;
  }

  /**
   * The only rule for the order of the groups of a member: by `pref`, and those without it after and as they are in the list.
   *
   * @template {{pref?: number}} T
   * @param {T[]} memberships Of one or several members: only those of the same member are compared, and the order among them is the same
   * @returns {T[]} Una copia, ordenada
   */
  static #byPref(memberships) {
    return memberships.map((m, i) => ({ m, i })).sort((a, b) => (a.m.pref ?? Infinity) - (b.m.pref ?? Infinity) || a.i - b.i).map(({ m }) => m);
  }

  /**
   * @template {{member: string, pref?: number}} T
   * @param {T[]} memberships
   * @param {string} member
   * @returns {T[]} Those of its groups, by `pref`; those without it, after and as they are in the list. The first that is not `isLoose` is the main one
   */
  static inMember(memberships, member) {
    return Membership.#byPref(memberships.filter(m => m.member === member));
  }

  /**
   * @param {{member: string, memberOf: string, position?: number}[]} memberships
   * @param {string} group
   * @param {Set<string>} of The ids of that kind: the sites
   * @returns {string[]} The members of that kind it has, in order: the first site is the default one
   */
  static membersOf(memberships, group, of) {
    return Membership.inGroup(memberships, group).filter(m => of.has(m.member)).map(m => m.member);
  }

  /**
   * @template {{memberOf: string, position?: number}} T
   * @param {T[]} memberships
   * @param {string} group
   * @returns {T[]} Those of its members, by `position`; those without it, after and as they are in the list
   */
  static inGroup(memberships, group) {
    return memberships.filter(m => m.memberOf === group).sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));
  }

  /**
   * @param {{memberOf: string, position?: number}[]} memberships
   * @param {string} group
   * @returns {number} That of a new member of the group: the last one
   */
  static nextPosition(memberships, group) {
    return Math.max(0, ...memberships.filter(m => m.memberOf === group).map(m => m.position ?? 0)) + 1;
  }

  /**
   * Puts them in another order: among the members of their group (`memberOf`, which numbers the group again with `position`) or among the groups of their member
   * (`member`, which numbers its groups again with `pref`, without those that only take part). The first one is the main one. Only they move: the others
   * stay in place. The list stays in the same order, and only those fields change.
   *
   * @template {{id: string, member: string, memberOf: string, position?: number, pref?: number}} T
   * @param {T[]} memberships
   * @param {string[]} ids Those being ordered, already in their order: all of the same group, or of the same member
   * @param {'member' | 'memberOf'} among Among whom: the members of the group, or the groups of the member
   * @returns {T[]}
   */
  static reordered(memberships, ids, among) {
    const byId = new Map(memberships.map(m => [m.id, m]));
    const wanted = ids.map(id => byId.get(id)).filter(m => m !== undefined && (among === 'memberOf' || !Membership.isLoose(m)));
    if (!wanted.length) return memberships;
    const moving = new Set(wanted);
    const order = among === 'memberOf' ? Membership.inGroup(memberships, wanted[0].memberOf) : Membership.inMember(memberships, wanted[0].member).filter(m => !Membership.isLoose(m));
    let next = 0;
    const numbers = new Map(order.map(m => (moving.has(m) ? wanted[next++] : m)).map((m, i) => [m, i + 1]));
    const field = among === 'memberOf' ? 'position' : 'pref';
    return memberships.map(m => (numbers.has(m) ? { ...m, [field]: numbers.get(m) } : m));
  }

  /**
   * @param {{member: string, memberOf: string}[]} memberships
   * @param {string} id
   * @param {Set<string>} of The ids of that kind: the sites
   * @returns {{site: string, from: string} | undefined} Its first member of that kind, climbing the tree until whoever has one: its own and, if not, what it inherits
   */
  static firstUp(memberships, id, of) {
    const up = Membership.valueUp(Membership.groupByMember(memberships.filter(m => !of.has(m.member))), id, from => Membership.membersOf(memberships, from, of)[0]);
    return up && { site: up.value, from: up.from };
  }

  /**
   * The only walk of the whole chain of groups, in one direction (`memberDeep`, `memberOfDeep` and the change that would close a circle). Unlike
   * `groupByMember`, it follows all the groups of each one and not only the main one; only those that are not `isLoose`. A circle is not repeated: each one enters once.
   *
   * @param {{member: string, memberOf: string, roleName?: string}[]} memberships
   * @param {string} id Where it starts
   * @param {'up' | 'down'} direction `up`: the groups it is in, and those of these; `down`: those that are in it, and those of these
   * @returns {Set<string>} It and everything it reaches, even if it is in no membership
   */
  static reach(memberships, id, direction) {
    const [from, to] = direction === 'up' ? ['member', 'memberOf'] : ['memberOf', 'member'];
    const reached = new Set([id]);
    const pending = [id];
    for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
      for (const m of memberships) {
        if (m[from] === node && !reached.has(m[to]) && !Membership.isLoose(m)) { reached.add(m[to]); pending.push(m[to]); }
      }
    }
    return reached;
  }

  /**
   * @param {Map<string, string>} groups What `groupByMember` gives
   * @param {string} id
   * @param {(id: string) => any} valueOf What each one of those on the way says
   * @returns {{value: any, from: string} | undefined} The first thing found climbing the tree, and whose it is: nothing is copied
   */
  static valueUp(groups, id, valueOf) {
    let from = /** @type {string | undefined} */ (id);
    for (let step = 0; from !== undefined && step < 8; step++, from = groups.get(from)) {
      const value = valueOf(from);
      if (value !== undefined) return { value, from };
    }
    return undefined;
  }

  /**
   * @param {Map<string, string>} groups What `groupByMember` gives
   * @param {string} id
   * @returns {string | undefined} The highest of what it hangs from: of an employee, their department and of this, `Tomates SA`
   */
  static topGroup(groups, id) {
    const path = Membership.pathUp(groups, id);
    return path.length > 1 ? path.at(-1) : undefined;
  }

  /**
   * @param {Map<string, string>} groups What `groupByMember` gives
   * @param {string} id
   * @returns {string[]} It and everything above it: of an employee, they, their department and `Tomates SA`
   */
  static pathUp(groups, id) {
    const path = [id];
    for (let up = groups.get(id); up !== undefined && path.length < 9; up = groups.get(up)) path.push(up);
    return path;
  }

  /**
   * @param {{id: string, member: string, memberOf: string, pref?: number}[]} memberships
   * @param {string} member
   * @param {string | undefined} memberOf Without it, it stops being where it was
   * @param {string} id That of the membership, if it has to be created
   * @returns {any[]} With that member there instead of in its main one, and there as the main one (`pref` 1); the rest stays. The same list if nothing changes
   */
  static placed(memberships, member, memberOf, id) {
    const now = Membership.groupByMember(memberships).get(member);
    if ((now ?? '') === (memberOf ?? '')) return memberships;
    const others = memberships.filter(m => m.member !== member || m.memberOf !== now);
    return memberOf ? Membership.first(others, { id, member, memberOf }) : others;
  }

  /**
   * @template {{id: string, member: string, pref?: number}} T
   * @param {T[]} memberships
   * @param {{id: string, member: string, memberOf: string, roleName?: string, position?: number}} added Una pertenencia nueva
   * @returns {any[]} With it at the end of the list and, if it is not `isLoose`, as the main one of its member (`pref` 1): those of that member become 2, 3...
   */
  static first(memberships, added) {
    if (Membership.isLoose(added)) return [...memberships, added];
    const behind = new Map(Membership.inMember(memberships, added.member).filter(m => !Membership.isLoose(m)).map((m, i) => [m, i + 2]));
    return [...memberships.map(m => (behind.has(m) ? { ...m, pref: behind.get(m) } : m)), { ...added, pref: 1 }];
  }

  /**
   * @param {{id: string, member: string, memberOf: string, roleName?: string, position?: number, pref?: number}} json
   * @returns {Membership}
   */
  static fromJSON(json) {
    return new Membership(json);
  }

  /** @returns {Record<string, any>} Only what is known */
  toJSON() {
    return Object.fromEntries(Object.entries(this).filter(([, value]) => value !== undefined));
  }
}
