// How a contacts entry is painted in a list (`<wax-item-list>`, from lib/webawesome-extras): with the icon of its role, the name it is read by
// (`OrganizationsEntry.shownNames`) and a grey note. It is used by the list of each screen (`MasterEditorView`) and by its memberships (`MembersView`).
// It brings the typical icons and no note; an application sets its own (`EntryList.ICONS`, `EntryList.noteOf`).

export class EntryList {
    /** The icon of each role: the first of its roles that has one */
    static ICONS = /** @type {Record<string, string>} */ ({ person: '👤', organization: '🏢', team: '👥', site: '📍' });

    /** The grey note of each line, if a screen does not give its own
     * @type {(entry: Record<string, any>) => string | undefined} */
    static noteOf = () => undefined;

    /** @param {{roles?: string[]}} entry @returns {string | undefined} */
    static iconOf(entry) {
        const role = entry.roles?.find(r => EntryList.ICONS[r]);
        return role && EntryList.ICONS[role];
    }

    /**
     * @param {Record<string, any>} entry
     * @param {Map<string, string>} names What `OrganizationsEntry.shownNames` gives
     * @param {{key?: string, note?: string}} [extra] Another key than its own (a membership) and another note than `noteOf`'s
     * @returns {{key: string, name: string, icon?: string, note?: string, faded?: boolean}} A line of a `<wax-item-list>`
     */
    static itemOf(entry, names, { key = entry.id, note = EntryList.noteOf(entry) } = {}) {
        return { key, icon: EntryList.iconOf(entry), name: names.get(entry.id) ?? entry.id, note };
    }
}
