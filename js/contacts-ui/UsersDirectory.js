// @ts-check

// Lo que se lee para ver a los usuarios: como sale cada uno en la lista (su nombre, si esta activo y sus grupos directos) y en que grupos esta de verdad,
// subiendo por la jerarquia. Solo cuentan los grupos de las clases que la pantalla ofrece. No pinta nada: `UsersView`.

import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Membership } from '../contacts/Membership.js';
import { StoreQuery } from '../contacts/StoreQuery.js';
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class UsersDirectory {
    /**
     * @param {MasterEditor.Stores} repo
     * @param {string[]} kinds Las clases que se pueden elegir como grupo
     * @returns {Promise<UsersDirectory.Context>} Lo leido de una vez: como se lee cada entrada, las pertenencias y cual es cada grupo
     */
    static async contextOf(repo, kinds) {
        const [entries, memberships] = await Promise.all(['entries', 'memberships'].map(kind => StoreQuery.all(repo.storeOf(kind))));
        const groups = new Map((await Promise.all(kinds.map(async kind => [...await StoreQuery.ids(repo.storeOf(kind))].map(id => /** @type {[string, string]} */ ([id, kind]))))).flat());
        return { names: OrganizationsEntry.shownNames(entries, memberships), memberships, groups };
    }

    /**
     * @param {Record<string, any>} user
     * @param {UsersDirectory.Context} context
     * @returns {UsersDirectory.Row}
     */
    static rowOf(user, { names, memberships, groups }) {
        const direct = Membership.inMember(memberships, user.id).filter(m => !Membership.isLoose(m) && groups.has(m.memberOf));
        return {
            id: user.id, userName: user.userName, name: names.get(user.id) ?? user.id, active: OrganizationsEntry.isActive(user),
            groups: direct.map(m => names.get(m.memberOf) ?? m.memberOf)
        };
    }

    /** @param {UsersDirectory.Row} row @returns {string} Lo que va en gris tras el usuario: la persona, sus grupos y, si no puede entrar, que no */
    static noteOf({ name, groups, active }) {
        return [name, groups.join(', '), active ? '' : 'inactivo'].filter(Boolean).join(' · ');
    }

    /**
     * @param {UsersDirectory.Context} context
     * @param {Record<string, string>} titles El titulo de cada clase de grupo
     * @returns {{value: string, label: string, group: string}[]} Los grupos que se pueden elegir, por su nombre
     */
    static choicesOf({ names, groups }, titles) {
        return [...groups].map(([id, kind]) => ({ value: id, label: names.get(id) ?? id, group: titles[kind] ?? kind }))
            .sort((a, b) => a.label.localeCompare(b.label, 'es'));
    }

    /**
     * Los grupos en los que acaba un usuario: los suyos y los de esos, hasta arriba. Una sola consulta (`memberDeep`, `Membership.reach`).
     *
     * @param {MasterEditor.Stores} repo
     * @param {string} id El usuario
     * @param {UsersDirectory.Context} context
     * @returns {Promise<string[]>} Sus nombres, por orden alfabetico
     */
    static async effectiveGroups(repo, id, { names, groups }) {
        const reached = await StoreQuery.list(repo.storeOf('memberships'), { filter: { memberDeep: id } });
        return [...new Set(reached.map(m => m.memberOf).filter(group => groups.has(group)))]
            .map(group => names.get(group) ?? group).sort((a, b) => a.localeCompare(b, 'es'));
    }
}

/**
 * @typedef {object} UsersDirectory.Context
 * @property {Map<string, string>} names Como se lee cada entrada (`OrganizationsEntry.shownNames`)
 * @property {{member: string, memberOf: string}[]} memberships
 * @property {Map<string, string>} groups Los grupos que se pueden elegir, con su clase
 *
 * @typedef {object} UsersDirectory.Row
 * @property {string} id
 * @property {string} userName
 * @property {string} name La persona, como se lee
 * @property {boolean} active
 * @property {string[]} groups Sus grupos directos
 */
