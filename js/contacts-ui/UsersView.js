// La pantalla de los usuarios: la lista de cuentas a un lado y al otro su ficha, con el nombre de usuario, si esta activo, los grupos en los que esta y los
// que acaba teniendo por la jerarquia. No es un editor nuevo, es lo que ya hay puesto junto: `MasterEditorView` (la lista y el formulario, con sus campos como
// datos), `MembersView` (los grupos de una persona, como en su ficha) y `UsersEditor` (quien valida y escribe). Lo nuevo es el cambio de contraseña, que solo sale si
// la aplicacion da quien las guarda (`passwords`): la contraseña vive en los campos de la ventana hasta que vuelve la llamada, y no pasa por los editores ni el repositorio.
// Importa `MasterEditorView`, `MembersView`, `Floating`, `DetailsBlock`, `UsersEditor`, `UsersDirectory`, `PasswordChange` y `Input`, `Button` (lib/controls-ui).

import { MembershipEditor } from '../contacts/MembershipEditor.js';
import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Button } from '../controls-ui/Button.js';
import { Input } from '../controls-ui/Input.js';
import { DetailsBlock } from './DetailsBlock.js';
import { Floating } from './Floating.js';
import { MasterEditorView } from './MasterEditorView.js';
import { MembersView } from './MembersView.js';
import { PasswordChange } from './PasswordChange.js';
import { UsersDirectory } from './UsersDirectory.js';
import { UsersEditor } from './UsersEditor.js';
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class UsersView {
    /** Los textos */
    static LABELS = {
        groups: 'Grupos', effective: 'En total (con la jerarquía)', none: 'Ninguno.', newTitle: 'Nuevo usuario', existing: 'Persona que ya está (si no, una nueva)',
        password: 'Cambiar contraseña', passwordTitle: 'Contraseña de', passwordNew: 'Contraseña nueva', passwordAgain: 'Repite la contraseña', passwordDone: 'Cambiar', passwordChanged: 'Contraseña cambiada.',
        remove: 'Quitar cuenta', removeQuestion: 'La persona se queda, con sus grupos, pero pierde el usuario y ya no podrá entrar.', active: 'Activo', inactive: 'No puede entrar'
    };

    /** El titulo de cada clase de grupo en el selector */
    static KIND_TITLES = { persons: 'Personas', organizations: 'Organizaciones', teams: 'Equipos', sites: 'Sedes' };

    /** Los campos de la ficha: la cuenta y el nombre de la persona */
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

    /** El usuario abierto, para la linea de grupos de verdad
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
            labels: { new: 'Nuevo', newTitle: L.newTitle, remove: L.remove }, removeQuestion: L.removeQuestion,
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

    /** Dibuja la pantalla y pinta la lista */
    start() {
        return this.#screen.start();
    }

    /** Vuelve a leer lo que hay */
    refresh() {
        return this.#screen.refresh();
    }

    /** @param {any} user @returns {HTMLElement} Lo que va bajo los datos: sus grupos, los de verdad y, si hay quien guarde contraseñas, cambiarla */
    #panel(user) {
        this.#id = user.id;
        this.#passwordStatus.textContent = '';
        this.#showEffective();
        const change = !this.#password ? [] : [this.#make('div', { className: 'campos-fila' }, [this.#passwordButton(user), this.#passwordStatus])];
        return this.#make('div', {}, [this.#members.show(user.id), this.#effective, ...change]);
    }

    /** Los grupos en los que acaba el abierto, para leerlos; se repinta con cada cambio de los suyos */
    async #showEffective() {
        const id = this.#id;
        if (id === null) return;
        const groups = await UsersDirectory.effectiveGroups(this.#repo, id, await this.#context());
        if (id === this.#id) this.#effective.textContent = `${UsersView.LABELS.effective}: ${groups.join(', ') || UsersView.LABELS.none}`;
    }

    /** @param {any} user @returns {HTMLElement} */
    #passwordButton(user) {
        const button = Button.make(this.#document, { text: UsersView.LABELS.password });
        button.addEventListener('click', async () => {
            if (await this.#askPassword(user)) this.#passwordStatus.textContent = UsersView.LABELS.passwordChanged;
        });
        return button;
    }

    /**
     * La ventana de la contraseña nueva, dos veces. Lo escrito solo esta en sus dos cajas: se vacian en cuanto vuelve la llamada, salga bien o mal, y al cerrar.
     *
     * @param {any} user
     * @returns {Promise<boolean>} Si se cambio
     */
    async #askPassword(user) {
        const L = UsersView.LABELS;
        const boxes = [L.passwordNew, L.passwordAgain].map(label => Input.make(this.#document, { type: 'password', label }));
        for (const box of boxes) box.setAttribute('autocomplete', 'new-password');
        const clear = () => { for (const box of boxes) /** @type {any} */ (box).value = ''; };
        const status = this.#make('p', { className: 'calendario-nota' });
        let changed = false;
        await Floating.dialog({
            document: this.#document, title: `${L.passwordTitle} ${user.userName}`, doneLabel: null,
            body: finish => {
                const go = Button.make(this.#document, { text: L.passwordDone, primary: true });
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
 * @property {MasterEditor.Stores} repo Los almacenes de los editores (`storeOf`): el de siempre, o uno sobre la red (`WireRepository`)
 * @property {HTMLElement} element Donde se dibuja
 * @property {PasswordChange.Port} [passwords] Quien guarda las contraseñas; sin el, la pantalla no ofrece cambiarlas
 * @property {string[]} [groups] Las clases que se pueden elegir como grupo; por defecto, las de `MembershipEditor.DEFAULTS`
 * @property {Document} [document]
 */
