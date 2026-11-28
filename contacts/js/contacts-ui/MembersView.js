// Who is in something, or where someone is: the list of the memberships of an entry, with their role, and add, change the role and remove without leaving its record.
// It serves both directions: in a team or an organization the people show (`own: 'memberOf'`), and in a person, where they are (`own: 'member'`).
// It paints and collects the clicks; the one that validates and writes is the `MembershipEditor` it is given. It goes inside a form that is not its own, so it does not use `<form>`.
// Each list is a `<wax-item-list>` (lib/webawesome-extras, which the page loads) with the lines that `EntryList` gives, the one of all the screens: each entry with its icon and how it is read. It imports `Floating`, `Elements` and `EntryList`.

import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Membership } from '../contacts/Membership.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
import { Elements } from './Elements.js';
import { Floating } from './Floating.js';
import { EntryList } from './EntryList.js';
/** @import { MembershipEditor } from '../contacts/MembershipEditor.js' */
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class MembersView {
    /** The texts: the same in a team, in an organization and in a person */
    static LABELS = { title: 'Pertenencias', empty: 'Ninguna.', add: 'Nuevo', role: 'Rol', editRole: 'Cambiar el rol', remove: 'Quitar', principal: 'Principal', makePrincipal: 'Hacer principal' };

    /** @type {MembersView.Options} */
    #options;

    /** @type {Document} */
    #document;

    /** @type {HTMLElement} */
    element;

    /** The entry whose memberships are shown
     * @type {string | null} */
    #id = null;

    /**
     * What goes in the record of an entry: who is inside and what it belongs to, each list grouped by roles.
     *
     * @param {Omit<MembersView.Options, 'own' | 'choices' | 'labels'> & {members: MembersView.Options['choices'], groups: MembersView.Options['choices'], hasMembers?: (entry: any) => boolean, noteOf?: (entry: any) => Promise<string | undefined>}} options
     * `members`: who can be inside; `groups`: what it can belong to; `hasMembers`: whether that entry can have members; `noteOf`: a note below
     * @returns {(entry: any) => HTMLElement}
     */
    static panel({ members, groups, hasMembers = () => true, noteOf, hideEmpty, ...options }) {
        // Without members it can be left unshown; what it belongs to, always: from there its first organization is set
        const inside = new MembersView({ ...options, hideEmpty, own: 'memberOf', choices: members, labels: { title: 'Miembros' } });
        const outside = new MembersView({ ...options, own: 'member', choices: groups, labels: { title: 'Pertenece a' } });
        return entry => {
            const box = (options.document ?? globalThis.document).createElement('div');
            box.append(...(hasMembers(entry) ? [inside.show(entry.id)] : []), outside.show(entry.id));
            noteOf?.(entry).then(text => { if (text) box.append(Object.assign(box.ownerDocument.createElement('p'), { className: 'calendario-nota', textContent: text })); });
            return box;
        };
    }

    /** @param {MembersView.Options} options */
    constructor(options) {
        this.#options = { ...options, labels: { ...MembersView.LABELS, ...options.labels } };
        this.#document = options.document ?? globalThis.document;
        this.element = this.#make('div', { className: 'campos-partidos' });
        // It repaints on its own only when the memberships or the entries (their names) change, whoever changes them
        options.editor.repo?.changes?.addEventListener('change', () => this.#refreshLater());
    }

    /** Several writes in a row, only once */
    #refreshScheduled = false;

    #refreshLater() {
        if (this.#refreshScheduled || this.#id === null) return;
        this.#refreshScheduled = true;
        setTimeout(() => { this.#refreshScheduled = false; this.refresh(); }, 0);
    }

    /** @param {string} tag @param {Record<string, any>} [props] @param {(Node | string)[]} [children] @returns {any} */
    #make(tag, props = {}, children = []) {
        const element = this.#document.createElement(tag);
        Object.assign(element, props);
        element.append(...children);
        return element;
    }

    /** @returns {'member' | 'memberOf'} The other end of a membership */
    get #other() {
        return this.#options.own === 'memberOf' ? 'member' : 'memberOf';
    }

    /**
     * @param {string} id The entry
     * @returns {HTMLElement} What has to go on the page, which is painted as soon as it is read
     */
    show(id) {
        this.#id = id;
        this.refresh();
        return this.element;
    }

    /** Reads what is stored and paints the list and the add part */
    async refresh() {
        const o = this.#options;
        const id = this.#id;
        const [memberships, choices, entries] = await Promise.all([o.editor.list(), o.choices(), StoreQuery.all(o.editor.repo.storeOf('entries'))]);
        if (id !== this.#id) return;   // while it was being read another record was opened
        const names = OrganizationsEntry.shownNames(entries, memberships);
        const byId = new Map(entries.map(e => [e.id, e]));
        // Only what can be chosen here: in an organization, the teams and not who is in them. In their order, since the first one is the main one: the members
        // of a group, by `position`; the groups of someone, by `pref`
        const shown = memberships.filter(m => m[o.own] === id && choices.some(c => c.value === m[this.#other]));
        const mine = o.own === 'memberOf' ? Membership.inGroup(shown, id) : Membership.inMember(shown, id);

        this.element.hidden = Boolean(o.hideEmpty) && !mine.length;
        this.element.replaceChildren(
            this.#make('div', { className: 'campos-seccion' }, [this.#make('h4', { className: 'section-label', textContent: `${o.labels.title} (${mine.length})` }), this.#adder(MembersView.offered(choices, mine, this.#other, Boolean(o.once)))]),
            ...(mine.length ? this.#byRole(mine, choices, names, byId) : [this.#make('p', { className: 'calendario-nota', textContent: o.labels.empty })])
        );
    }

    /**
     * @param {Record<string, any>[]} mine
     * @param {{value: string, label: string, group?: string}[]} choices
     * @param {Map<string, string>} names How each entry is read
     * @param {Map<string, any>} byId The entries
     * @returns {HTMLElement[]} One list for each `group` of what can be chosen, with its title and without the empty ones; without groups, a single one
     */
    #byRole(mine, choices, names, byId) {
        const groupOf = (/** @type {Record<string, any>} */ m) => choices.find(c => c.value === m[this.#other])?.group;
        const o = this.#options;
        return [...new Set(choices.map(c => c.group))].flatMap(group => {
            const kept = mine.filter(m => groupOf(m) === group);
            if (!kept.length) return [];
            // How what is in this group is sorted: by name, if the order says nothing; otherwise its own, with the main one first or all by hand
            const order = choices.find(c => c.group === group)?.order ?? 'name';
            const nameOf = (/** @type {Record<string, any>} */ m) => names.get(m[this.#other]) ?? m[this.#other];
            const rows = order === 'name' ? [...kept].sort((x, y) => nameOf(x).localeCompare(nameOf(y), 'es')) : kept;
            const reorder = /** @type {any} */ (o.editor).reorder?.bind(o.editor);
            // It is read, not chosen: the list keeps none marked. Removing is also done by swiping the line
            const list = /** @type {HTMLElement & {swipeLabel: string, movable: boolean, items: any[], select: (key: string | null) => void}} */ (this.#document.createElement('wax-item-list'));
            list.className = 'campos-miembros';
            list.swipeLabel = o.labels.remove;
            list.addEventListener('wax-select', () => list.select(null));
            list.addEventListener('wax-swipe', event => this.#write(() => o.editor.remove(/** @type {CustomEvent<{key: string}>} */ (event).detail.key)));
            if (order === 'manual' && reorder) {
                list.movable = true;
                list.addEventListener('wax-move', event => this.#write(() => reorder(/** @type {CustomEvent<{keys: string[]}>} */ (event).detail.keys, o.own)));
            }
            list.items = rows.map(m => EntryList.itemOf(byId.get(m[this.#other]) ?? { id: m[this.#other] }, names, { key: m.id }));
            // What each line has (its role, whether it is the main one, removing it) are its own buttons, on the right
            rows.forEach((m, i) => {
                const actions = this.#actions(m, order === 'first' && reorder ? rows.map(r => r.id) : null, i);
                actions.slot = m.id;
                list.append(actions);
            });
            return [...(group ? [this.#make('h5', { className: 'campos-rol-titulo', textContent: `${group} (${rows.length})` })] : []), list];
        });
    }

    /**
     * @param {Record<string, any>} membership
     * @param {string[] | null} order Those of its list, in order, if in it which one is the main one (the first) counts
     * @param {number} index Its place in it
     * @returns {HTMLElement} Its buttons: the role, the main one and remove, which only shows on hovering (`.item-risky`)
     */
    #actions(membership, order, index) {
        const o = this.#options;
        const role = o.roles === false ? [] : [this.#roleButton(membership)];
        const remove = Elements.button(this.#document, { text: '×', title: o.labels.remove, label: o.labels.remove });
        remove.classList.add('item-risky');
        remove.addEventListener('click', () => this.#write(() => o.editor.remove(membership.id)));
        /** @type {HTMLElement[]} */
        const principal = [];
        if (order && order.length > 1) {
            if (index === 0) principal.push(this.#make('span', { className: 'campos-principal', textContent: '★', title: o.labels.principal }));
            else {
                const make = Elements.button(this.#document, { text: '☆', title: o.labels.makePrincipal, label: o.labels.makePrincipal });
                make.addEventListener('click', () => this.#write(() => /** @type {any} */ (o.editor).reorder([membership.id, ...order.filter(id => id !== membership.id)], o.own)));
                principal.push(make);
            }
        }
        return this.#make('span', { className: 'members-row' }, [...role, ...principal, remove]);
    }

    /**
     * «Nuevo»: a window to choose one of those that exist or create it, with its role.
     *
     * @param {{value: string, label: string, roleName?: string}[]} choices
     * @returns {HTMLElement}
     */
    #adder(choices) {
        const o = this.#options;
        const add = Elements.button(this.#document, { text: o.labels.add });
        add.addEventListener('click', async () => {
            const role = o.roles === false ? null : this.#roleInput('');
            const picked = await Floating.pickOrCreate({ document: this.#document, title: o.labels.add, choices, creators: o.creators, extra: role ? [role] : [] });
            // What is chosen can say which role it enters with (a team in a group, which takes part); otherwise, the one that is typed
            const roleName = choices.find(c => c.value === picked)?.roleName ?? role?.value;
            if (picked) await this.#write(() => o.editor.create({ [o.own]: this.#id, [this.#other]: picked, ...(roleName && { roleName }) }));
        });
        return add;
    }

    /**
     * The note of a team or an organization without a site of its own: the one it inherits from whoever is above it, which is not copied but climbed up the tree to say it.
     *
     * @param {MasterEditor.Stores} repo
     * @param {{id: string}} entry
     * @returns {Promise<string | undefined>} «Sede: Campo Norte, la de Club Pinar.»; nothing, if it has its own or nobody above has one
     */
    static async inheritedSite(repo, entry) {
        const sites = repo.storeOf('sites');
        const [siteIds, all] = await Promise.all([StoreQuery.ids(sites), StoreQuery.all(repo.storeOf('memberships'))]);
        const up = Membership.firstUp(all, entry.id, siteIds);
        if (!up || up.from === entry.id) return undefined;
        const from = await StoreQuery.one(repo.storeOf('entries'), up.from);
        return `Sede: ${(await StoreQuery.one(sites, up.site))?.name}, la de ${from ? OrganizationsEntry.fullName(from) : up.from}.`;
    }

    /**
     * @param {{value: string, label: string}[]} choices
     * @param {Record<string, any>[]} mine What the open entry already has
     * @param {'member' | 'memberOf'} other The other end of a membership
     * @param {boolean} once Whether a place is not repeated
     * @returns {{value: string, label: string}[]} What is offered when adding: with `once`, without what is already there (a user is not added twice to their group); otherwise, everything, since a different role in the same place is another membership
     */
    static offered(choices, mine, other, once) {
        if (!once) return choices;
        const there = new Set(mine.map(m => m[other]));
        return choices.filter(c => !there.has(c.value));
    }

    /**
     * The role is read as text, and pressing it lets you change it: Enter or leaving the box saves it, and Esc leaves it as it was.
     *
     * @param {Record<string, any>} membership
     * @returns {HTMLElement}
     */
    #roleButton(membership) {
        const o = this.#options;
        const slot = this.#make('span', { className: 'campos-rol' });
        const text = this.#make('button', { type: 'button', textContent: membership.roleName || o.labels.role, title: o.labels.editRole, className: membership.roleName ? '' : 'vacio' });
        text.addEventListener('click', () => {
            const input = this.#roleInput(membership.roleName ?? '');
            let cancelled = false;
            input.addEventListener('keydown', event => { if (event.key === 'Escape') { cancelled = true; slot.replaceChildren(text); } });
            input.addEventListener('blur', () => {
                if (cancelled || input.value.trim() === (membership.roleName ?? '')) slot.replaceChildren(text);
                else this.#write(() => o.editor.save(membership.id, { roleName: input.value }));
            });
            slot.replaceChildren(input);
            input.updateComplete.then(() => input.focus());
        });
        slot.append(text);
        return slot;
    }

    /** @param {string} value @returns {any} A box for the role: Enter leaves it written, without submitting the outer form */
    #roleInput(value) {
        const input = Elements.input(this.#document, { value, placeholder: this.#options.labels.role });
        input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } });
        return input;
    }

    /** @param {() => Promise<any>} action */
    async #write(action) {
        const o = this.#options;
        try {
            await action();
            await (o.onChange?.() ?? Promise.resolve());
            await this.refresh();
        } catch (e) {
            this.element.append(this.#make('p', { className: 'calendario-nota', textContent: /** @type {Error} */ (e).message }));
        }
    }
}

/**
 * @typedef {object} MembersView.Options
 * @property {Pick<MembershipEditor, 'list' | 'create' | 'remove'> & Partial<MembershipEditor>} editor Whoever validates and writes; `save` is only needed with roles
 * @property {'member' | 'memberOf'} own What the open entry is in a membership: `memberOf` in a team or organization, `member` in a person
 * @property {() => Promise<{value: string, label: string, group?: string, roleName?: string, order?: 'name' | 'first' | 'manual'}[]>} choices What can be chosen for the
 *   other end, each time it is read. `group`: the title under which it shows; `roleName`: the role it enters with, without asking; `order`: how its group is sorted, by
 *   name (as usual), with the main one first (★) or all by hand (dragging)
 * @property {Partial<typeof MembersView.LABELS>} [labels] In case a screen wants them different
 * @property {boolean} [hideEmpty] Not visible with nobody: what almost no entry has, like the people of a football team
 * @property {boolean} [once] When adding, what is already there is not offered: for whoever does not repeat a place (the groups of a user)
 * @property {boolean} [roles] `false`: without a role, when the relationship does not have one, like the teams of an organization
 * @property {{label: string, create: (name: string) => Promise<string>}[]} [creators] What can be created from here, if it is not among what exists
 * @property {() => Promise<void>} [onChange] What to do when something changes
 * @property {Document} [document]
 */
