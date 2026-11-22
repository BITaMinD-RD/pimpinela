// The users screen: the list of accounts on one side and their record on the other, with the user name, whether it is active, the groups it is in and the ones
// it ends up in through the hierarchy. It is not a new editor, it is what is already in place put together: `MasterEditorView` (the list and the form, with its fields as
// data), `MembersView` (the groups of a person, as in their record) and `UsersEditor` (who validates and writes). What is new is the password change, which only shows if
// the application gives whoever stores them (`passwords`): the password lives in the fields of the window until the call returns, and does not go through the editors or the repository.
// Importa `MasterEditorView`, `MembersView`, `Floating`, `DetailsBlock`, `UsersEditor`, `UsersDirectory`, `PasswordChange` y `Elements`.

import { MembershipEditor } from '../contacts/MembershipEditor.js';
import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Elements } from './Elements.js';
import { DetailsBlock } from './DetailsBlock.js';
import { Floating } from './Floating.js';
import { MasterEditorView } from './MasterEditorView.js';
import { MembersView } from './MembersView.js';
import { PasswordChange } from './PasswordChange.js';
import { UsersDirectory } from './UsersDirectory.js';
import { UsersEditor } from './UsersEditor.js';
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class UsersView {
    /** The texts */
    static LABELS = {
        groups: 'Grupos', effective: 'En total (con la jerarquía)', none: 'Ninguno.', newTitle: 'Nuevo usuario', existing: 'Persona que ya está (si no, una nueva)',
        password: 'Cambiar contraseña', passwordTitle: 'Contraseña de', passwordNew: 'Contraseña nueva', passwordAgain: 'Repite la contraseña', passwordDone: 'Cambiar', passwordChanged: 'Contraseña cambiada.',
        remove: 'Quitar cuenta', removeQuestion: 'La persona se queda, con sus grupos, pero pierde el usuario y ya no podrá entrar.', active: 'Activo', inactive: 'No puede entrar'
    };

    /** The title of each kind of group in the selector */
    static KIND_TITLES = { persons: 'Personas', organizations: 'Organizaciones', teams: 'Equipos', sites: 'Sedes' };

    /** The fields of the record: the account and the name of the person */
    static FIELDS = [
        { key: 'userName', label: 'Usuario', details: true },
        { key: 'active', label: UsersView.LABELS.active, type: 'boolean', details: true, valueFrom: (/** @type {any} */ user) => !user || OrganizationsEntry.isActive(user),
            display: (/** @type {boolean} */ yes) => (yes ? 'Sí' : UsersView.LABELS.inactive) },
        ...DetailsBlock.FIELDS.filter(field => ['name', 'familyName'].includes(field.key))
    ];

    /** @type {MasterEditor.Stores} */
    #repo;

    /** @type {UsersView.Options} */
    #options;

    /** @type {Document} */
    #document;

    /** @type {UsersEditor} */
    #editor;

    /** @type {string[]} */
    #kinds;

    /** @type {MasterEditorView} */
    #screen;

    /** @type {MembersView} */
    #members;

    /** @type {PasswordChange | null} */
    #password;

    /** The open user, for the line of real groups
     * @type {string | null} */
    #id = null;

    /** @type {HTMLElement} */
    #effective;

    /** @type {HTMLElement} */
    #passwordStatus;

    /** @param {UsersView.Options} options */
    constructor(options) {
        this.#options = options;
        this.#repo = options.repo;
        this.#document = options.document ?? globalThis.document;
        this.#kinds = options.groups ?? MembershipEditor.DEFAULTS.groups;
        this.#editor = new UsersEditor(options.repo);
        this.#password = options.passwords ? new PasswordChange(options.passwords) : null;
        const L = UsersView.LABELS;
        this.#effective = this.#make('p', { className: 'calendario-nota' });
        this.#passwordStatus = this.#make('p', { className: 'calendario-nota' });
        this.#members = new MembersView({
            editor: new MembershipEditor(options.repo, undefined, { groups: this.#kinds }), own: 'member', once: true, labels: { title: L.groups }, document: this.#document,
            choices: async () => UsersDirectory.choicesOf(await this.#context(), UsersView.KIND_TITLES), onChange: () => this.#showEffective()
        });
        this.#screen = new MasterEditorView({
            editor: this.#editor, element: options.element, document: this.#document, fields: UsersView.FIELDS, merge: false, pin: false,
            labels: { newTitle: L.newTitle, remove: L.remove }, removeQuestion: L.removeQuestion,
            context: () => this.#context(), titleOf: user => user.userName, searchOf: user => `${user.userName} ${OrganizationsEntry.fullName(user)}`,
            noteOf: (user, context) => UsersDirectory.noteOf(UsersDirectory.rowOf(user, context)), fadedOf: user => !OrganizationsEntry.isActive(user),
            askOnNew: async () => [{ key: 'person', label: L.existing, choices: await this.#editor.candidates() }],
            panel: user => this.#panel(user)
        });
    }

    /** @returns {Promise<UsersDirectory.Context>} */
    #context() {
        return UsersDirectory.contextOf(this.#repo, this.#kinds);
    }

    /** @param {string} tag @param {Record<string, any>} [props] @param {(Node | string)[]} [children] @returns {any} */
    #make(tag, props = {}, children = []) {
        const element = this.#document.createElement(tag);
        Object.assign(element, props);
        element.append(...children);
        return element;
    }

    /** Draws the screen and paints the list */
    start() {
        return this.#screen.start();
    }

    /** Reads again what is there */
    refresh() {
        return this.#screen.refresh();
    }

    /** @param {any} user @returns {HTMLElement} What goes below the data: its groups, the real ones and, if there is someone to store passwords, changing it */
    #panel(user) {
        this.#id = user.id;
        this.#passwordStatus.textContent = '';
        this.#showEffective();
        const change = !this.#password ? [] : [this.#make('div', { className: 'campos-fila' }, [this.#passwordButton(user), this.#passwordStatus])];
        return this.#make('div', {}, [this.#members.show(user.id), this.#effective, ...change]);
    }

    /** The groups the open one ends up in, to read them; repainted with each change of its own */
    async #showEffective() {
        const id = this.#id;
        if (id === null) return;
        const groups = await UsersDirectory.effectiveGroups(this.#repo, id, await this.#context());
        if (id === this.#id) this.#effective.textContent = `${UsersView.LABELS.effective}: ${groups.join(', ') || UsersView.LABELS.none}`;
    }

    /** @param {any} user @returns {HTMLElement} */
    #passwordButton(user) {
        const button = Elements.button(this.#document, { text: UsersView.LABELS.password });
        button.addEventListener('click', async () => {
            if (await this.#askPassword(user)) this.#passwordStatus.textContent = UsersView.LABELS.passwordChanged;
        });
        return button;
    }

    /**
     * The window for the new password, twice. What is typed only lives in its two boxes: they are emptied as soon as the call returns, whether it went well or not, and on closing.
     *
     * @param {any} user
     * @returns {Promise<boolean>} Whether it was changed
     */
    async #askPassword(user) {
        const L = UsersView.LABELS;
        const boxes = [L.passwordNew, L.passwordAgain].map(label => Elements.input(this.#document, { type: 'password', label }));
        for (const box of boxes) box.setAttribute('autocomplete', 'new-password');
        const clear = () => { for (const box of boxes) /** @type {any} */ (box).value = ''; };
        const status = this.#make('p', { className: 'calendario-nota' });
        let changed = false;
        await Floating.dialog({
            document: this.#document, title: `${L.passwordTitle} ${user.userName}`, doneLabel: null,
            body: finish => {
                const go = Elements.button(this.#document, { text: L.passwordDone, primary: true });
                const send = async () => {
                    const problem = await /** @type {PasswordChange} */ (this.#password).apply(user.id, /** @type {any} */ (boxes[0]).value, /** @type {any} */ (boxes[1]).value);
                    clear();
                    status.textContent = problem ?? '';
                    if (!problem) { changed = true; finish(true); }
                };
                go.addEventListener('click', send);
                boxes[1].addEventListener('keydown', event => { if (event.key === 'Enter') send(); });
                return [...boxes, status, go];
            }
        });
        clear();
        return changed;
    }
}

/**
 * @typedef {object} UsersView.Options
 * @property {MasterEditor.Stores} repo The stores of the editors (`storeOf`): the usual one, or one over the network (`WireRepository`)
 * @property {HTMLElement} element Where it is drawn
 * @property {PasswordChange.Port} [passwords] Whoever stores the passwords; without it, the screen does not offer to change them
 * @property {string[]} [groups] The kinds that can be chosen as a group; by default, those of `MembershipEditor.DEFAULTS`
 * @property {Document} [document]
 */
