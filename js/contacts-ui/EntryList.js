// Como se pinta una entrada de contactos en una lista (`<wax-item-list>`, de lib/webawesome-extras): con el dibujito de su rol, el nombre con que se lee
// (`OrganizationsEntry.shownNames`) y una nota en gris. La usan la lista de cada pantalla (`MasterEditorView`) y sus pertenencias (`MembersView`).
// Trae los dibujitos tipicos y ninguna nota; una aplicacion pone los suyos (`EntryList.ICONS`, `EntryList.noteOf`).

export class EntryList {
    /** El dibujito de cada rol: el primero de sus roles que tenga uno */
    static ICONS = /** @type {Record<string, string>} */ ({ person: '👤', organization: '🏢', team: '👥', site: '📍' });

    /** La nota en gris de cada linea, si una pantalla no da la suya
     * @type {(entry: Record<string, any>) => string | undefined} */
    static noteOf = () => undefined;

    /** @param {{roles?: string[]}} entry @returns {string | undefined} */
    static iconOf(entry) {
        const role = entry.roles?.find(r => EntryList.ICONS[r]);
        return role && EntryList.ICONS[role];
    }

    /**
     * @param {Record<string, any>} entry
     * @param {Map<string, string>} names Lo que da `OrganizationsEntry.shownNames`
     * @param {{key?: string, note?: string}} [extra] Otra clave que la suya (una pertenencia) y otra nota que la de `noteOf`
     * @returns {{key: string, name: string, icon?: string, note?: string, faded?: boolean}} A line of a `<wax-item-list>`
     */
    static itemOf(entry, names, { key = entry.id, note = EntryList.noteOf(entry) } = {}) {
        return { key, icon: EntryList.iconOf(entry), name: names.get(entry.id) ?? entry.id, note };
    }
}
