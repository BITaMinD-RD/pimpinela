// @ts-check

// The editor of users: the `EntryEditor` of the `users` kind (the account: `userName` and `active`) with what changes by being an account and not just
// any entry. Creating is a new person or giving the account to one that is already there; removing is removing the `user` role (the person stays, with their
// groups); the list comes sorted by `userName` by the store itself. It never stores a password: that belongs to `PasswordChange`.

import { EntryEditor } from '../contacts/EntryEditor.js';
import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class UsersEditor extends EntryEditor {
    /** @type {EntryEditor} Whoever creates the person and gives them the role */
    #persons;

    /** @param {MasterEditor.Stores} repo */
    constructor(repo) {
        super(repo, 'users');
        this.sources = false;   // the account has no sources: the person has them
        this.#persons = new EntryEditor(repo, 'persons');
    }

    /** @returns {Promise<any[]>} By `userName`, which the store knows how to sort */
    async list() {
        return StoreQuery.list(this.repo.storeOf('users'), { sort: [{ property: 'userName' }] });
    }

    /** @returns {Promise<{value: string, label: string}[]>} The people who do not have an account yet, by name */
    async candidates() {
        const [entries, memberships] = await Promise.all(['entries', 'memberships'].map(kind => StoreQuery.all(this.repo.storeOf(kind))));
        const names = OrganizationsEntry.shownNames(entries, memberships);
        return entries.filter(e => e.roles?.includes('person') && !e.roles.includes('user'))
            .map(e => ({ value: e.id, label: names.get(e.id) ?? e.id })).sort((a, b) => a.label.localeCompare(b.label, 'es'));
    }

    /**
     * @param {MasterEditor.Values & {person?: string, userName?: string, active?: boolean}} values `person`: the person who is already there and receives the account; without it, a new one is created
     * @returns {Promise<any>} The account
     */
    async create({ person, ...account }) {
        if (!person) return super.create({ ...account, roles: ['person', 'user'] });
        const known = await StoreQuery.one(this.repo.storeOf('persons'), person);
        if (!known) throw new Error(`No hay ninguna persona ${person}`);
        if (known.roles?.includes('user')) throw new Error('Esa persona ya tiene cuenta');
        const { userName, active } = account;
        return this.#persons.save(person, { roles: [...known.roles, 'user'], userName, ...(active !== undefined && { active }) });
    }

    /**
     * Removing the account deletes nobody: the person loses the `user` role (and with it, `userName` and `active`) and keeps the rest, their groups too.
     *
     * @param {string} id
     * @returns {Promise<Record<string, any> & {files: string[]}>}
     */
    async remove(id) {
        if (!await StoreQuery.one(this.repo.storeOf('users'), id)) throw new Error(`No hay ningún usuario ${id}`);
        /** @type {Record<string, any> & {files: string[]}} */
        const summary = { files: [] };
        await this.put(summary, 'users', users => users.filter(user => user.id !== id));
        return summary;
    }

    /** @returns {Promise<MasterEditor.Reference[]>} Nothing: no membership blocks removing an account */
    async references() {
        return [];
    }

    /** @returns {Promise<MasterEditor.Reference[]>} Nothing goes away with it */
    async carried() {
        return [];
    }
}
