// @ts-check

// El editor de los usuarios: el `EntryEditor` de la clase `users` (la cuenta: `userName` y `active`) con lo que cambia al ser una cuenta y no una entrada
// cualquiera. Dar de alta es una persona nueva o darle la cuenta a una que ya esta; quitar es quitar el rol `user` (la persona se queda, y con sus
// grupos); la lista sale ordenada por `userName` del propio almacen. Nunca guarda una contraseña: eso es de `PasswordChange`.

import { EntryEditor } from '../contacts/EntryEditor.js';
import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { StoreQuery } from '../contacts/StoreQuery.js';
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class UsersEditor extends EntryEditor {
    /** @type {EntryEditor} Quien da de alta a la persona y le da el rol */
    #persons;

    /** @param {MasterEditor.Stores} repo */
    constructor(repo) {
        super(repo, 'users');
        this.sources = false;   // la cuenta no tiene fuentes: las tiene la persona
        this.#persons = new EntryEditor(repo, 'persons');
    }

    /** @returns {Promise<any[]>} Por `userName`, que el almacen sabe ordenar */
    async list() {
        return StoreQuery.list(this.repo.storeOf('users'), { sort: [{ property: 'userName' }] });
    }

    /** @returns {Promise<{value: string, label: string}[]>} Las personas que aun no tienen cuenta, por su nombre */
    async candidates() {
        const [entries, memberships] = await Promise.all(['entries', 'memberships'].map(kind => StoreQuery.all(this.repo.storeOf(kind))));
        const names = OrganizationsEntry.shownNames(entries, memberships);
        return entries.filter(e => e.roles?.includes('person') && !e.roles.includes('user'))
            .map(e => ({ value: e.id, label: names.get(e.id) ?? e.id })).sort((a, b) => a.label.localeCompare(b.label, 'es'));
    }

    /**
     * @param {MasterEditor.Values & {person?: string, userName?: string, active?: boolean}} values `person`: la persona que ya esta y recibe la cuenta; sin ella, se da de alta una nueva
     * @returns {Promise<any>} La cuenta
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
     * Quitar la cuenta no borra a nadie: la persona pierde el rol `user` (y con el, `userName` y `active`) y conserva lo demas, sus grupos tambien.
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

    /** @returns {Promise<MasterEditor.Reference[]>} Nada: quitar una cuenta no la bloquea ninguna pertenencia */
    async references() {
        return [];
    }

    /** @returns {Promise<MasterEditor.Reference[]>} Nada se va con ella */
    async carried() {
        return [];
    }
}
