// Quien esta en algo, o donde esta alguien: la lista de las pertenencias de una entrada, con su rol, y añadir, cambiar el rol y quitar sin salir de su ficha.
// Sirve para las dos direcciones: en un equipo o una organizacion salen las personas (`own: 'memberOf'`), y en una persona, donde esta (`own: 'member'`).
// Pinta y recoge los clics; quien valida y escribe es el `MembershipEditor` que le dan. Va dentro de un formulario que no es suyo, asi que no usa `<form>`.
// Cada lista es un `<wax-item-list>` (lib/controls-ui, que la pagina importa) con las lineas que da `EntryList`, la de todas las pantallas: cada entrada con su dibujito y como se lee. Importa `Floating`, `Input`, `Button` (lib/controls-ui) y `EntryList`.

import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Membership } from '../contacts/Membership.js';
import { StoreQuery } from '../contacts/StoreQuery.js';
import { Button } from '../controls-ui/Button.js';
import { Input } from '../controls-ui/Input.js';
import { Floating } from './Floating.js';
import { EntryList } from './EntryList.js';
/** @import { MembershipEditor } from '../contacts/MembershipEditor.js' */
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class MembersView {
    /** Los textos: los mismos en un equipo, en una organizacion y en una persona */
    static LABELS = { title: 'Pertenencias', empty: 'Ninguna.', add: 'Nuevo', role: 'Rol', editRole: 'Cambiar el rol', remove: 'Quitar', principal: 'Principal', makePrincipal: 'Hacer principal' };

    /** @type {MembersView.Options} */
    #options;

    /** @type {Document} */
    #document;

    /** @type {HTMLElement} */
    element;

    /** La entrada de la que se ven las pertenencias
     * @type {string | null} */
    #id = null;

    /**
     * Lo que va en la ficha de una entrada: quien hay dentro y a que pertenece, cada lista agrupada por roles.
     *
     * @param {Omit<MembersView.Options, 'own' | 'choices' | 'labels'> & {members: MembersView.Options['choices'], groups: MembersView.Options['choices'], hasMembers?: (entry: any) => boolean, noteOf?: (entry: any) => Promise<string | undefined>}} options
     * `members`: quien puede estar dentro; `groups`: a que se puede pertenecer; `hasMembers`: si esa entrada puede tener miembros; `noteOf`: una nota debajo
     * @returns {(entry: any) => HTMLElement}
     */
    static panel({ members, groups, hasMembers = () => true, noteOf, hideEmpty, ...options }) {
        // Sin miembros se puede no enseñar; a que pertenece, siempre: desde ahi se le pone su primera organizacion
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
        // Se repinta solo cuando cambian las pertenencias o las entradas (sus nombres), las cambie quien las cambie
        options.editor.repo?.changes?.addEventListener('change', () => this.#refreshLater());
    }

    /** Varias escrituras seguidas, una sola vez */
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

    /** @returns {'member' | 'memberOf'} La otra punta de una pertenencia */
    get #other() {
        return this.#options.own === 'memberOf' ? 'member' : 'memberOf';
    }

    /**
     * @param {string} id La entrada
     * @returns {HTMLElement} Lo que hay que poner en la pagina, que se pinta en cuanto se lee
     */
    show(id) {
        this.#id = id;
        this.refresh();
        return this.element;
    }

    /** Lee lo que hay guardado y pinta la lista y lo de añadir */
    async refresh() {
        const o = this.#options;
        const id = this.#id;
        const [memberships, choices, entries] = await Promise.all([o.editor.list(), o.choices(), StoreQuery.all(o.editor.repo.storeOf('entries'))]);
        if (id !== this.#id) return;   // mientras se leia se ha abierto otra ficha
        const names = OrganizationsEntry.shownNames(entries, memberships);
        const byId = new Map(entries.map(e => [e.id, e]));
        // Solo lo que se puede elegir aqui: en una organizacion, los equipos y no quien este en ellos. En su orden, que el primero es el principal: los miembros
        // de un grupo, por `position`; los grupos de alguien, por `pref`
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
     * @param {Map<string, string>} names Como se lee cada entrada
     * @param {Map<string, any>} byId Las entradas
     * @returns {HTMLElement[]} Una lista por cada `group` de lo que se puede elegir, con su titulo y sin las vacias; sin grupos, una sola
     */
    #byRole(mine, choices, names, byId) {
        const groupOf = (/** @type {Record<string, any>} */ m) => choices.find(c => c.value === m[this.#other])?.group;
        const o = this.#options;
        return [...new Set(choices.map(c => c.group))].flatMap(group => {
            const kept = mine.filter(m => groupOf(m) === group);
            if (!kept.length) return [];
            // Como se ordena lo de este grupo: por el nombre, si el orden no dice nada; si no, el suyo, con el principal primero o todo a mano
            const order = choices.find(c => c.group === group)?.order ?? 'name';
            const nameOf = (/** @type {Record<string, any>} */ m) => names.get(m[this.#other]) ?? m[this.#other];
            const rows = order === 'name' ? [...kept].sort((x, y) => nameOf(x).localeCompare(nameOf(y), 'es')) : kept;
            const reorder = /** @type {any} */ (o.editor).reorder?.bind(o.editor);
            // Se lee, no se elige: la lista no se queda con ninguna marcada. Quitar tambien se hace deslizando la linea
            const list = /** @type {import('../controls-ui/WaxItemList.js').WaxItemList} */ (this.#document.createElement('wax-item-list'));
            list.className = 'campos-miembros';
            list.swipeLabel = o.labels.remove;
            list.addEventListener('wax-select', () => list.select(null));
            list.addEventListener('wax-swipe', event => this.#write(() => o.editor.remove(/** @type {CustomEvent<{key: string}>} */ (event).detail.key)));
            if (order === 'manual' && reorder) {
                list.movable = true;
                list.addEventListener('wax-move', event => this.#write(() => reorder(/** @type {CustomEvent<{keys: string[]}>} */ (event).detail.keys, o.own)));
            }
            list.items = rows.map(m => EntryList.itemOf(byId.get(m[this.#other]) ?? { id: m[this.#other] }, names, { key: m.id }));
            // Lo de cada linea (su rol, si es la principal, quitarla) son botones suyos, a la derecha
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
     * @param {string[] | null} order Las de su lista, en orden, si en ella cuenta cual es la principal (la primera)
     * @param {number} index Su sitio en ella
     * @returns {HTMLElement} Sus botones: el rol, la principal y quitar, que solo se ve al pasar por encima (`.item-risky`)
     */
    #actions(membership, order, index) {
        const o = this.#options;
        const role = o.roles === false ? [] : [this.#roleButton(membership)];
        const remove = Button.make(this.#document, { text: '×', title: o.labels.remove, label: o.labels.remove });
        remove.classList.add('item-risky');
        remove.addEventListener('click', () => this.#write(() => o.editor.remove(membership.id)));
        /** @type {HTMLElement[]} */
        const principal = [];
        if (order && order.length > 1) {
            if (index === 0) principal.push(this.#make('span', { className: 'campos-principal', textContent: '★', title: o.labels.principal }));
            else {
                const make = Button.make(this.#document, { text: '☆', title: o.labels.makePrincipal, label: o.labels.makePrincipal });
                make.addEventListener('click', () => this.#write(() => /** @type {any} */ (o.editor).reorder([membership.id, ...order.filter(id => id !== membership.id)], o.own)));
                principal.push(make);
            }
        }
        return this.#make('span', { className: 'row' }, [...role, ...principal, remove]);
    }

    /**
     * «Nuevo»: una ventana para elegir uno de los que hay o crearlo, con su rol.
     *
     * @param {{value: string, label: string, roleName?: string}[]} choices
     * @returns {HTMLElement}
     */
    #adder(choices) {
        const o = this.#options;
        const add = Button.make(this.#document, { text: o.labels.add });
        add.addEventListener('click', async () => {
            const role = o.roles === false ? null : this.#roleInput('');
            const picked = await Floating.pickOrCreate({ document: this.#document, title: o.labels.add, choices, creators: o.creators, extra: role ? [role] : [] });
            // Lo que se elige puede decir con que rol entra (un equipo en un grupo, que participa); si no, el que se escriba
            const roleName = choices.find(c => c.value === picked)?.roleName ?? role?.value;
            if (picked) await this.#write(() => o.editor.create({ [o.own]: this.#id, [this.#other]: picked, ...(roleName && { roleName }) }));
        });
        return add;
    }

    /**
     * La nota de un equipo o una organizacion sin sede propia: la que hereda de quien tiene encima, que no se copia sino que se sube por el arbol para decirla.
     *
     * @param {MasterEditor.Stores} repo
     * @param {{id: string}} entry
     * @returns {Promise<string | undefined>} «Sede: Campo Norte, la de Club Pinar.»; sin nada, si tiene una propia o nadie de arriba la tiene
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
     * @param {Record<string, any>[]} mine Lo que ya tiene la entrada abierta
     * @param {'member' | 'memberOf'} other La otra punta de una pertenencia
     * @param {boolean} once Si no se repite sitio
     * @returns {{value: string, label: string}[]} Lo que se ofrece al añadir: con `once`, sin lo que ya esta (un usuario no se añade dos veces a su grupo); si no, todo, que un rol distinto en el mismo sitio es otra pertenencia
     */
    static offered(choices, mine, other, once) {
        if (!once) return choices;
        const there = new Set(mine.map(m => m[other]));
        return choices.filter(c => !there.has(c.value));
    }

    /**
     * El rol se lee como un texto, y al pulsarlo se puede cambiar: Intro o salir de la caja lo guarda, y Esc lo deja como estaba.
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

    /** @param {string} value @returns {any} Una caja para el rol: Intro la deja escrita, sin guardar el formulario de fuera */
    #roleInput(value) {
        const input = Input.make(this.#document, { value, placeholder: this.#options.labels.role });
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
 * @property {Pick<MembershipEditor, 'list' | 'create' | 'remove'> & Partial<MembershipEditor>} editor Quien valida y escribe; `save` solo hace falta con roles
 * @property {'member' | 'memberOf'} own Que es la entrada abierta en una pertenencia: `memberOf` en un equipo u organizacion, `member` en una persona
 * @property {() => Promise<{value: string, label: string, group?: string, roleName?: string, order?: 'name' | 'first' | 'manual'}[]>} choices Lo que se puede elegir para la
 *   otra punta, cada vez que se lee. `group`: el titulo bajo el que sale; `roleName`: el rol con que entra, sin preguntarlo; `order`: como se ordena su grupo, por el
 *   nombre (lo de siempre), con la principal primero (★) o todo a mano (arrastrando)
 * @property {Partial<typeof MembersView.LABELS>} [labels] Por si alguna pantalla los quiere distintos
 * @property {boolean} [hideEmpty] Sin nadie no se ve: lo que casi ninguna entrada tiene, como las personas de un equipo de futbol
 * @property {boolean} [once] Al añadir no se ofrece lo que ya esta: para quien no repite sitio (los grupos de un usuario)
 * @property {boolean} [roles] `false`: sin rol, cuando la relacion no lo tiene, como los equipos de una organizacion
 * @property {{label: string, create: (name: string) => Promise<string>}[]} [creators] Lo que se puede crear desde aqui, si no esta entre lo que hay
 * @property {() => Promise<void>} [onChange] Que hacer cuando cambia algo
 * @property {Document} [document]
 */
