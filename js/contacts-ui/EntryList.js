// La lista de entradas de contactos: una `ItemList` (lib/controls-ui) que sabe pintar una entrada, con el dibujito de su rol, el nombre con que se lee
// (`OrganizationsEntry.shownNames`) y una nota en gris. La usan la lista de cada pantalla (`MasterEditorView`) y sus pertenencias (`MembersView`).
// Trae los dibujitos tipicos y ninguna nota; una aplicacion pone los suyos (`EntryList.ICONS`, `EntryList.noteOf`).

import { ItemList } from '../controls-ui/ItemList.js';

export class EntryList extends ItemList {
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
     * @returns {ListItem}
     */
    static itemOf(entry, names, { key = entry.id, note = EntryList.noteOf(entry) } = {}) {
        return { key, icon: EntryList.iconOf(entry), name: names.get(entry.id) ?? entry.id, note };
    }

    /**
     * @param {Record<string, any>[]} entries
     * @param {Map<string, string>} names
     */
    setEntries(entries, names) {
        this.setItems(entries.map(e => EntryList.itemOf(e, names)));
    }
}
