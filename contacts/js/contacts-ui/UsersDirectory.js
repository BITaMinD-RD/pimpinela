// @ts-check

// What is read to see the users: how each one shows in the list (their name, whether they are active and their direct groups) and which groups they are really in,
// going up the hierarchy. Only the groups of the kinds the screen offers count. It draws nothing: `UsersView` does.

import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Membership } from '../contacts/Membership.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class UsersDirectory {
    /**
     * @param {MasterEditor.Stores} repo
     * @param {string[]} kinds The kinds that can be chosen as a group
     * @returns {Promise<UsersDirectory.Context>} What is read in one go: how each entry is read, the memberships and which kind each group is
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

    /** @param {UsersDirectory.Row} row @returns {string} What goes in grey after the user: the person, their groups and, if they cannot sign in, that */
    static noteOf({ name, groups, active }) {
        return [name, groups.join(', '), active ? '' : 'inactivo'].filter(Boolean).join(' · ');
    }

    /**
     * @param {UsersDirectory.Context} context
     * @param {Record<string, string>} titles The title of each kind of group
     * @returns {{value: string, label: string, group: string}[]} The groups that can be chosen, by name
     */
    static choicesOf({ names, groups }, titles) {
        return [...groups].map(([id, kind]) => ({ value: id, label: names.get(id) ?? id, group: titles[kind] ?? kind }))
            .sort((a, b) => a.label.localeCompare(b.label, 'es'));
    }

    /**
     * The groups a user ends up in: their own and those of those, all the way up. A single query (`memberDeep`, `Membership.reach`).
     *
     * @param {MasterEditor.Stores} repo
     * @param {string} id The user
     * @param {UsersDirectory.Context} context
     * @returns {Promise<string[]>} Their names, in alphabetical order
     */
    static async effectiveGroups(repo, id, { names, groups }) {
        const reached = await StoreQuery.list(repo.storeOf('memberships'), { filter: { memberDeep: id } });
        return [...new Set(reached.map(m => m.memberOf).filter(group => groups.has(group)))]
            .map(group => names.get(group) ?? group).sort((a, b) => a.localeCompare(b, 'es'));
    }
}

/**
 * @typedef {object} UsersDirectory.Context
 * @property {Map<string, string>} names How each entry is read (`OrganizationsEntry.shownNames`)
 * @property {{member: string, memberOf: string}[]} memberships
 * @property {Map<string, string>} groups The groups that can be chosen, with their kind
 *
 * @typedef {object} UsersDirectory.Row
 * @property {string} id
 * @property {string} userName
 * @property {string} name The person, as read
 * @property {boolean} active
 * @property {string[]} groups Their direct groups
 */
