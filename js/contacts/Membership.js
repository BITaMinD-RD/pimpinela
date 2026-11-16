// @ts-check

/**
 * Que una persona forma parte de una organizacion o de un equipo, y con que rol: una cantante, un tesorero, una jefa de proyecto. El rol es
 * un texto que pone quien lo usa: esta libreria no sabe de deporte ni de empresas. Quien tiene dos roles en el mismo sitio tiene dos pertenencias.
 *
 * Los campos se llaman como en schema.org (`member`, `memberOf`, `roleName`, `position`); la clase no, porque alli es `OrganizationRole`.
 *
 * Cada pertenencia se guarda una vez, del miembro a su grupo, y los dos sentidos se leen de ahi. Hay dos ordenes: el de los grupos de un miembro es el de
 * sus `pref` (el 1 es la principal: Pepito, en Tomasa antes que en su asociacion; como en vCard y JSContact), y el de los miembros de un grupo es `position`
 * (la sede principal es la 1). Las que no tienen `pref` van detras de las que lo tienen, y entre ellas como esten en la lista (`inMember`). Un alta va al
 * final, una baja deja un hueco que no estorba y reordenar vuelve a numerar el grupo. Ninguno de los dos depende de donde este cada una en la lista.
 *
 * Hay roles que no dicen donde esta un miembro sino en que participa (una empresa en un consorcio, `addLooseRole`): esas pertenencias no cuentan
 * para su principal ni para estar en un solo sitio.
 */
export class Membership {
  /** @type {Set<string>} */
  static #looseRoles = new Set();

  /**
   * Un rol que no dice donde esta su miembro, de quien use la libreria.
   *
   * @param {string} role
   */
  static addLooseRole(role) {
    Membership.#looseRoles.add(role);
  }

  /**
   * @param {{roleName?: string}} membership
   * @returns {boolean} Si dice en que participa y no donde esta
   */
  static isLoose(membership) {
    return membership.roleName !== undefined && Membership.#looseRoles.has(membership.roleName);
  }

  /** @type {string} */
  id;

  /** El id de la persona */
  /** @type {string} */
  member;

  /** El id de la organizacion o del equipo */
  /** @type {string} */
  memberOf;

  /** @type {string | undefined} */
  roleName;

  /** Su sitio entre los miembros del grupo: el 1 es el principal. Sin el, detras de los que lo tienen
   * @type {number | undefined} */
  position;

  /** Su sitio entre los grupos de su miembro: el 1 es el principal. Sin el, detras de los que lo tienen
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
   * @returns {Map<string, string>} Donde esta cada miembro: un equipo, en su organizacion. Quien esta en varios sitios, en el principal, que es el primero
   *   de los suyos (`inMember`) (como la primera sede): Pepito, en Tomasa aunque tambien sea de una asociacion. En lo que solo participa no esta (`isLoose`)
   */
  static groupByMember(memberships) {
    /** @type {Map<string, string>} */
    const groups = new Map();
    for (const m of Membership.#byPref(memberships)) if (!groups.has(m.member) && !Membership.isLoose(m)) groups.set(m.member, m.memberOf);
    return groups;
  }

  /**
   * La unica regla del orden de los grupos de un miembro: por `pref`, y las que no lo tienen detras y como esten en la lista.
   *
   * @template {{pref?: number}} T
   * @param {T[]} memberships De uno o de varios miembros: solo se comparan las de un mismo miembro, y el orden entre ellas es el mismo
   * @returns {T[]} Una copia, ordenada
   */
  static #byPref(memberships) {
    return memberships.map((m, i) => ({ m, i })).sort((a, b) => (a.m.pref ?? Infinity) - (b.m.pref ?? Infinity) || a.i - b.i).map(({ m }) => m);
  }

  /**
   * @template {{member: string, pref?: number}} T
   * @param {T[]} memberships
   * @param {string} member
   * @returns {T[]} Las de sus grupos, por `pref`; las que no lo tienen, detras y como esten en la lista. La primera que no es `isLoose` es la principal
   */
  static inMember(memberships, member) {
    return Membership.#byPref(memberships.filter(m => m.member === member));
  }

  /**
   * @param {{member: string, memberOf: string, position?: number}[]} memberships
   * @param {string} group
   * @param {Set<string>} of Los ids de esa clase: las sedes
   * @returns {string[]} Los miembros de esa clase que tiene, por orden: la primera sede es la de por defecto
   */
  static membersOf(memberships, group, of) {
    return Membership.inGroup(memberships, group).filter(m => of.has(m.member)).map(m => m.member);
  }

  /**
   * @template {{memberOf: string, position?: number}} T
   * @param {T[]} memberships
   * @param {string} group
   * @returns {T[]} Las de sus miembros, por `position`; las que no lo tienen, detras y como esten en la lista
   */
  static inGroup(memberships, group) {
    return memberships.filter(m => m.memberOf === group).sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));
  }

  /**
   * @param {{memberOf: string, position?: number}[]} memberships
   * @param {string} group
   * @returns {number} La de un miembro nuevo del grupo: el ultimo
   */
  static nextPosition(memberships, group) {
    return Math.max(0, ...memberships.filter(m => m.memberOf === group).map(m => m.position ?? 0)) + 1;
  }

  /**
   * Las pone en otro orden: entre los miembros de su grupo (`memberOf`, que vuelve a numerar el grupo con `position`) o entre los grupos de su miembro
   * (`member`, que vuelve a numerar sus grupos con `pref`, sin las que solo participan). El primero es el principal. Solo se mueven ellas: las demas se
   * quedan en su sitio. La lista queda en el mismo orden, y solo cambian esos campos.
   *
   * @template {{id: string, member: string, memberOf: string, position?: number, pref?: number}} T
   * @param {T[]} memberships
   * @param {string[]} ids Las que se ordenan, ya en su orden: todas del mismo grupo, o del mismo miembro
   * @param {'member' | 'memberOf'} among Entre quienes: los miembros del grupo, o los grupos del miembro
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
   * @param {Set<string>} of Los ids de esa clase: las sedes
   * @returns {{site: string, from: string} | undefined} Su primer miembro de esa clase, subiendo por el arbol hasta quien lo tenga: lo suyo y, si no, lo que hereda
   */
  static firstUp(memberships, id, of) {
    const up = Membership.valueUp(Membership.groupByMember(memberships.filter(m => !of.has(m.member))), id, from => Membership.membersOf(memberships, from, of)[0]);
    return up && { site: up.value, from: up.from };
  }

  /**
   * El unico recorrido de la cadena de grupos entera, en un sentido (`memberDeep`, `memberOfDeep` y el cambio que cerraria un circulo). A diferencia de
   * `groupByMember`, sigue todos los grupos de cada uno y no solo el principal; solo las que no son `isLoose`. Un circulo no se repite: cada uno entra una vez.
   *
   * @param {{member: string, memberOf: string, roleName?: string}[]} memberships
   * @param {string} id Por donde se empieza
   * @param {'up' | 'down'} direction `up`: los grupos en los que esta, y los de estos; `down`: los que estan en el, y los de estos
   * @returns {Set<string>} El y todo lo que alcanza, aunque no este en ninguna pertenencia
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
   * @param {Map<string, string>} groups Lo que da `groupByMember`
   * @param {string} id
   * @param {(id: string) => any} valueOf Lo que dice cada uno de los que hay por el camino
   * @returns {{value: any, from: string} | undefined} Lo primero que se encuentra subiendo por el arbol, y de quien es: nada se copia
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
   * @param {Map<string, string>} groups Lo que da `groupByMember`
   * @param {string} id
   * @returns {string | undefined} Lo mas alto de lo que cuelga: de un empleado, su departamento y de este, `Tomates SA`
   */
  static topGroup(groups, id) {
    const path = Membership.pathUp(groups, id);
    return path.length > 1 ? path.at(-1) : undefined;
  }

  /**
   * @param {Map<string, string>} groups Lo que da `groupByMember`
   * @param {string} id
   * @returns {string[]} El y todo lo que tiene encima: de un empleado, el, su departamento y `Tomates SA`
   */
  static pathUp(groups, id) {
    const path = [id];
    for (let up = groups.get(id); up !== undefined && path.length < 9; up = groups.get(up)) path.push(up);
    return path;
  }

  /**
   * @param {{id: string, member: string, memberOf: string, pref?: number}[]} memberships
   * @param {string} member
   * @param {string | undefined} memberOf Sin el, deja de estar donde estaba
   * @param {string} id El de la pertenencia, si hay que crearla
   * @returns {any[]} Con ese miembro ahi en vez de en su principal, y ahi como principal (`pref` 1); lo demas se queda. La misma lista si no cambia nada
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
   * @returns {any[]} Con ella detras de la lista y, si no es `isLoose`, como la principal de su miembro (`pref` 1): las de ese miembro pasan a 2, 3...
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

  /** @returns {Record<string, any>} Solo lo que se sabe */
  toJSON() {
    return Object.fromEntries(Object.entries(this).filter(([, value]) => value !== undefined));
  }
}
