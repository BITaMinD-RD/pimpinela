// Las pestañas de organizaciones y de equipos: la lista a un lado y al otro el formulario con lo tuyo, las fuentes (todas, en una lista que se edita en una ventana flotante),
// el alta de uno nuevo y fundir un duplicado. Es la misma pantalla para las dos: cada una trae sus campos. Pinta y recoge los clics; quien valida
// y escribe es el `MasterEditor` que le dan (`editor`), asi que no sabe de donde salen los datos.
//
// Se dibuja dentro de `element`, sin pedir nada a la pagina; necesita `TextSearch`, `Sources`, `Floating`, `SourcesField`, `DetailsBlock`, `Elements`, y `<wax-combobox>`, `<wax-ask-each>`, `<wax-list-manager>` (lib/webawesome-extras) y `Dirty` (lib/forms).

import { TextSearch } from '../text/TextSearch.js';
import { Sources } from '../contacts/Sources.js';
import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Membership } from '../contacts/Membership.js';
import { Duplicates } from '../contacts/Duplicates.js';
import { StoreQuery } from '../contacts/StoreQuery.js';
import { Dirty } from '../forms/Dirty.js';
import { Elements } from './Elements.js';
import { BackClose } from '../history/BackClose.js';
import { Floating } from './Floating.js';
import { DetailsBlock } from './DetailsBlock.js';
import { SourcesField } from './SourcesField.js';
import { ValueListField } from './ValueListField.js';
import { EntryList } from './EntryList.js';
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class MasterEditorView {
    /** Los textos: los mismos para cualquier cosa */
    /** Como se llama cada clase al preguntar por ella */
    static KIND_NAMES = /** @type {Record<string, string>} */ ({ persons: 'persona', organizations: 'organización', teams: 'equipo', sites: 'sede', users: 'usuario' });

    static LABELS = { newTitle: 'Nuevo', empty: 'Ningún resultado.', remove: 'Borrar' };

    /** @type {MasterEditor} */
    #editor;

    /** @type {HTMLElement} */
    #root;

    /** @type {MasterEditorView.Options} */
    #options;

    /** @type {Document} */
    #document;

    /** @type {any | null} La entrada abierta; null si es nueva */
    #current = null;

    /** @type {any[]} */
    #entries = [];

    /** @type {any} Lo que `options.context` dio la ultima vez, para los nombres y las listas */
    #context = {};

    /** @type {MasterEditorView.Above | undefined} Por donde sube lo que se hereda, leido del repositorio del editor si algun campo hereda */
    #above;

    /** Como se lee cada entrada, por su id
     * @type {Map<string, string>} */
    #names = new Map();

    /** @type {{view: string, competition: string}} Lo que filtran los selectores de arriba */
    #filter = { view: '', competition: '' };

    /** Si ya se puso el valor de serie del selector «Ver» (la primera vez, segun haya o no equipos seguidos) */
    #filterStarted = false;

    /** El `<wax-list-manager>` (lib/webawesome-extras: la pagina carga los elementos)
     * @type {HTMLElement & {items: any[], query: string, select: (key: string | null) => void}} */
    #list;

    /** Si el formulario abierto ha cambiado
     * @type {Dirty | null} */
    #dirty = null;

    /** @type {Record<string, HTMLElement>} */
    #ui = {};

    /** @param {MasterEditorView.Options} options */
    constructor(options) {
        this.#options = { ...options, labels: { ...MasterEditorView.LABELS, ...options.labels } };
        this.#editor = options.editor;
        this.#root = options.element;
        this.#document = options.document ?? globalThis.document;
    }

    /** @param {string} tag @param {Record<string, any>} [props] @param {(Node | string)[]} [children] @returns {any} */
    #make(tag, props = {}, children = []) {
        const element = this.#document.createElement(tag);
        Object.assign(element, props);
        element.append(...children);
        return element;
    }

    /**
     * Si una entrada pasa los filtros de arriba, segun los equipos con que se relaciona: un equipo es el suyo, un club son los suyos.
     *
     * @param {string[]} ids Los equipos de la entrada
     * @param {{view?: string, competition?: string}} filter `view`: `following` (los que sigues) o `related` (los que sigues y sus rivales); `competition`: una de las de `relations`
     * @param {MasterEditorView.Relations} relations
     * @returns {boolean}
     */
    static matches(ids, { view = '', competition = '' }, relations) {
        if (view === 'following' && !ids.some(id => relations.following.has(id))) return false;
        if (view === 'related' && !ids.some(id => relations.related.has(id))) return false;
        if (competition) {
            const wanted = relations.competitions.find(c => c.value === competition);
            if (!wanted || !ids.some(id => wanted.ids.has(id))) return false;
        }
        return true;
    }

    /**
     * Lo que lleva un campo al abrirse: lo que diga su `valueFrom` y, si no tiene, lo que la entrada tenga con su clave.
     *
     * @param {{key: string, valueFrom?: (entry: any, context: any) => any}} field
     * @param {any | null} entry
     * @param {any} context
     * @returns {any}
     */
    static valueOf(field, entry, context) {
        return typeof field.valueFrom === 'function' ? field.valueFrom(entry, context) : entry?.[field.key];
    }

    /**
     * Lo que valdria un campo que hereda (`inherits`) sin lo suyo: lo primero que diga alguien de arriba, subiendo por `memberOf` (`context.above`), y si
     * nadie dice nada, lo de su clase (`fallback`). Arriba se lee con el mismo `valueFrom`: vale igual para la direccion, el color o cualquier otra cosa.
     *
     * @param {{key: string, inherits?: boolean, valueFrom?: (entry: any, context: any) => any, fallback?: (entry: any, context: any) => any}} field
     * @param {any | null} entry
     * @param {MasterEditorView.Above | undefined} above
     * @param {any} context
     * @returns {{value: any, from?: string} | undefined} `from`: el nombre de quien lo dice; sin el, es lo de su clase
     */
    static underOf(field, entry, above, context) {
        if (!field.inherits || !entry) return undefined;
        const byId = new Map((above?.entries ?? []).map(e => [e.id, e]));
        const groups = Membership.groupByMember(above?.memberships ?? []);
        const up = above && Membership.valueUp(groups, groups.get(entry.id), id => {
            const value = byId.has(id) ? MasterEditorView.valueOf(field, byId.get(id), context) : undefined;
            return DetailsBlock.said(value) ? value : undefined;
        });
        if (up) {
            const holder = byId.get(up.from);
            return { value: up.value, from: OrganizationsEntry.fullName(holder) || Sources.nameOf(holder) || up.from };
        }
        const fallback = field.fallback?.(entry, context);
        return DetailsBlock.said(fallback) ? { value: fallback } : undefined;
    }

    /** Dibuja la pantalla y pinta la lista */
    async start() {
        const o = this.#options;
        const ui = this.#ui;
        // Lo que cambie en las entradas o sus pertenencias, lo escriba quien lo escriba, vuelve a pintar la lista: el nombre de una puede depender de otra
        this.#editor.repo.changes?.addEventListener('change', () => this.#listLater());
        // Los filtros de arriba: lo que sigues y la competicion (solo si la pantalla sabe relacionar cada entrada con sus equipos)
        const filterLabels = o.relations?.labels;
        ui.view = Elements.combobox(this.#document, { choices: filterLabels ? [
            { value: '', label: filterLabels.all }, { value: 'following', label: filterLabels.following }, { value: 'related', label: filterLabels.related }] : [], value: '' });
        ui.competition = Elements.combobox(this.#document, { choices: filterLabels ? [{ value: '', label: filterLabels.allCompetitions }] : [], value: '', emptyText: o.labels.empty });
        ui.filters = this.#make('div', { className: 'campos-filtros', hidden: !o.relations }, [ui.view, ui.competition]);
        ui.form = this.#make('form', { className: 'campos-form', hidden: true });
        this.#root.classList.add('campos');
        ui.filters.slot = 'filters';
        this.#list = /** @type {any} */ (this.#make('wax-list-manager', { searchPlaceholder: o.labels.search, newLabel: o.labels.new, empty: o.labels.empty }, [ui.filters]));
        this.#list.addEventListener('wax-select', event => this.#open(this.#entries.find(e => e.id === /** @type {CustomEvent} */ (event).detail.key) ?? null));
        this.#list.addEventListener('wax-new', async () => {
            const asked = o.askOnNew ? await Floating.ask({ document: this.#document, title: o.labels.new ?? o.labels.newTitle, fields: await o.askOnNew() }) : {};
            if (asked === null) return;
            await this.#open(null);
            Object.assign(ui.extra, asked);
        });
        this.#list.addEventListener('wax-query', () => this.#renderList());
        this.#root.replaceChildren(this.#list, ...(o.duplicates === false || o.merge === false ? [] : [this.#duplicatesSection()]), ui.form);
        for (const [name, combo] of [['view', ui.view], ['competition', ui.competition]]) {
            combo.addEventListener('change', () => { this.#filter[/** @type {'view' | 'competition'} */ (name)] = combo.value; this.#renderList(); });
        }
        ui.form.addEventListener('submit', event => this.#save(event));
        // El autocargador de webawesome-extras define el elemento cuando lo ve en la pagina, un momento despues: hasta entonces no tiene `select`
        await customElements.whenDefined('wax-list-manager');
        await this.#renderList();
    }

    /** Varias escrituras seguidas, una sola vez */
    #listScheduled = false;

    #listLater() {
        if (this.#listScheduled) return;
        this.#listScheduled = true;
        setTimeout(() => { this.#listScheduled = false; this.#renderList(); }, 0);
    }

    /** Vuelve a leer lo que hay (tras deshacer, por ejemplo): la lista y, si sigue existiendo, la entrada abierta */
    async refresh() {
        await this.#renderList();
        const entry = this.#current ? this.#entries.find(e => e.id === this.#current.id) : null;
        if (entry) await this.#open(entry);
        else if (this.#current) { this.#current = null; this.#ui.form.hidden = true; this.#list.select(null); }
    }

    /**
     * @param {string} id Abre esa entrada, que puede ser nueva: se vuelve a leer la lista
     */
    async open(id) {
        await this.#renderList();
        await this.#open(this.#entries.find(e => e.id === id) ?? null);
    }

    /** @param {string} [also] Una que tiene que salir aunque el filtro la deje fuera: la que se acaba de guardar */
    async #renderList(also) {
        this.#entries = await this.#editor.list();
        this.#context = await this.#options.context?.() ?? {};
        // Todas y sus pertenencias: de ahi salen lo que hereda cada una y el nombre con que se lee
        const [entries, memberships] = await Promise.all(['entries', 'memberships'].map(kind => StoreQuery.all(this.#editor.repo.storeOf(kind))));
        this.#above = { entries, memberships };
        this.#names = OrganizationsEntry.shownNames(entries, memberships);
        const relations = this.#options.relations && this.#context.relations;
        if (relations) this.#syncFilters(relations);
        // La abierta sale siempre, aunque el filtro la deje fuera: una recien creada no la sigues, y si no se veria como si no se hubiera guardado
        const filtered = relations ? this.#entries.filter(e => e.id === this.#current?.id || e.id === also || MasterEditorView.matches(this.#options.relations.idsOf(e, this.#context), this.#filter, relations)) : this.#entries;
        const visible = TextSearch.filter(filtered, this.#list.query, e => this.#options.searchOf?.(e) ?? this.#titleOf(e));
        const o = this.#options;
        this.#list.items = (visible.map(e => ({ ...EntryList.itemOf(e, this.#names, this.#options.noteOf ? { note: this.#options.noteOf(e, this.#context) } : {}),
            name: `${this.#titleOf(e)}${OrganizationsEntry.isPinned(e) ? ' 📌' : ''}`, ...(o.fadedOf?.(e, this.#context) && { faded: true }) })));
        this.#list.select(this.#current?.id ?? null);
    }

    /**
     * Pone las competiciones en su selector y, la primera vez, el valor de serie del otro: los que sigues, si sigues alguno.
     *
     * @param {MasterEditorView.Relations} relations
     */
    #syncFilters(relations) {
        const ui = this.#ui;
        if (!this.#filterStarted) {
            this.#filterStarted = true;
            this.#filter.view = relations.following.size ? 'following' : '';
            ui.view.value = this.#filter.view;
        }
        ui.competition.choices = [{ value: '', label: this.#options.relations.labels.allCompetitions }, ...relations.competitions];
        if (!relations.competitions.some(c => c.value === this.#filter.competition)) this.#filter.competition = '';
        ui.competition.value = this.#filter.competition;
    }

    /** @param {any} entry @returns {string} */
    /** @param {any} entry @returns {string} Como se llama: lo que diga la pantalla o, si no, el nombre con que se lee (`OrganizationsEntry.shownNames`) */
    #titleOf(entry) {
        return this.#options.titleOf?.(entry, this.#context) || this.#names.get(entry.id) || entry.id;
    }

    /** @param {any | null} entry null para una nueva */
    async #open(entry) {
        this.#current = entry;
        const o = this.#options;
        const ui = this.#ui;
        const choices = Object.fromEntries(await Promise.all(o.fields.filter(f => f.choices).map(async f => [f.key, await f.choices(this.#context)])));

        ui.status = this.#make('p', { className: 'calendario-nota' });
        ui.fields = {};
        ui.extra = {};
        ui.panels = [];
        ui.inheriting = new Set();
        const form = { read: () => this.#read(), write: (/** @type {Record<string, any>} */ values) => this.#fill(values) };
        // Un campo con `when` solo sale si la entrada lo cumple (el color y los tiempos, solo en un equipo que sigues); los de la misma `row` van en una fila
        const rows = [];
        // Los campos con `details` no van sueltos: se juntan en un `DetailsBlock`, en el sitio del primero
        const details = [];
        let detailsAt = -1;
        for (const f of o.fields.filter(field => !field.when || field.when(entry, this.#context))) {
            const group = f.details ? details : rows;
            if (f.type === 'panel') { ui.panels.push(f.edit(entry, form)); continue; }
            if (f.details && detailsAt < 0) detailsAt = rows.length;
            let row;
            if (f.type === 'checks') {
                const widget = this.#checks(choices[f.key], MasterEditorView.valueOf(f, entry, this.#context) ?? []);
                ui.fields[f.key] = widget;
                row = this.#make('div', { className: 'campos-orden-campo' }, [this.#make('span', { textContent: f.label }), widget]);
            } else if (f.type === 'values') {
                const own = MasterEditorView.valueOf(f, entry, this.#context) ?? [];
                const widget = ValueListField.make({ document: this.#document, values: own, typeLabel: f.typeLabel });
                ui.fields[f.key] = widget;
                // Una lista no se puede enseñar en gris dentro: lo que se hereda va debajo, mientras no tenga ninguno suyo
                const under = own.length ? undefined : MasterEditorView.underOf(f, entry, this.#above, this.#context);
                const inherited = under && this.#make('div', { className: 'campos-heredado', textContent: `${under.from ? `De ${under.from}` : 'Por defecto'}: ${under.value.map((/** @type {{value: string}} */ item) => item.value).join(', ')}` });
                row = this.#make('div', { className: 'campos-orden-campo' }, [this.#make('span', { textContent: f.label }), widget, ...(inherited ? [inherited] : [])]);
            } else {
                const own = MasterEditorView.valueOf(f, entry, this.#context);
                const under = MasterEditorView.underOf(f, entry, this.#above, this.#context);
                const value = DetailsBlock.said(own) ? own : under?.value ?? own;
                const input = f.type === 'select'
                    ? Elements.combobox(this.#document, { choices: choices[f.key], value: value ?? '', emptyLabel: f.empty === null ? undefined : f.empty ?? '(ninguno)', emptyText: o.labels.empty })
                    : f.type === 'multi'
                    ? this.#make('select', { className: 'input', multiple: true },
                        choices[f.key].map(/** @param {{value: string, label: string}} c */ c => this.#make('option', { value: c.value, textContent: c.label })))
                    : f.type === 'color'
                    ? this.#colorPicker(f)
                    : f.type === 'boolean'
                    ? Elements.toggle(this.#document, f.label)
                    : Elements.input(this.#document, {
                        type: f.type === 'textarea' ? 'textarea' : f.type === 'number' ? 'number' : 'text', label: f.label, rows: 2,
                        placeholder: f.placeholder?.(entry, this.#context) ?? '', ...(f.type === 'number' ? { inputmode: 'numeric' } : {})
                    });
                if (f.type === 'multi') for (const option of input.options) option.selected = (value ?? []).includes(option.value);
                else if (f.type === 'boolean') input.checked = Boolean(value);
                else if (f.type !== 'select') input.value = typeof value === 'number' ? String(value) : value ?? '';   // texto, como una caja del navegador
                if (f.title) input.title = f.title;
                ui.fields[f.key] = input;
                // Una caja (wa-input, wa-textarea) y un interruptor (wa-switch) llevan su etiqueta dentro y van solos; lo demas, en una etiqueta
                if (['wa-input', 'wa-textarea', 'wa-switch'].includes(input.localName)) {
                    if (f.narrow) input.classList.add('estrecho');
                    if (f.type === 'boolean') input.classList.add('campos-interruptor');
                    row = input;
                } else {
                    row = this.#make('label', { className: f.narrow ? 'estrecho' : '' }, [`${f.label} `, input]);
                }
                if (under) row = this.#inheriting(f.key, input, row, under, DetailsBlock.said(own));
            }
            const previous = group.at(-1);
            if (f.row && previous?.row === f.row) previous.node.append(row);
            else group.push({ row: f.row, node: f.row ? this.#make('div', { className: 'campos-fila' }, [row]) : row });
        }
        ui.save = Elements.button(this.#document, { type: 'submit', text: 'Guardar' });
        if (details.length) {
            const visible = o.fields.filter(f => f.details && (!f.when || f.when(entry, this.#context)));
            const shown = visible.filter(f => !['name', 'familyName'].includes(f.key) && f.type !== 'panel').map(f => {
                const own = MasterEditorView.valueOf(f, entry, this.#context);
                const under = DetailsBlock.said(own) ? undefined : MasterEditorView.underOf(f, entry, this.#above, this.#context);
                const value = under ? under.value : own;
                return { key: f.key, label: f.label, value: f.display ? f.display(value, this.#context) : value, ...(under && { inherited: under.from ?? '' }) };
            });
            rows.splice(detailsAt, 0, { node: DetailsBlock.make({
                document: this.#document, title: entry ? this.#titleOf(entry) : '', rows: details.map(d => d.node), items: shown, save: ui.save, open: !entry,
                aside: entry ? visible.filter(f => f.type === 'panel').map(f => f.show(entry)).filter(Boolean) : [], editAside: ui.panels,
                onCancel: () => this.#cancel()
            }) });
        }

        ui.sources = !this.#editor.sources ? null : SourcesField.make({ document: this.#document, sources: entry?.sources ?? [], known: this.#entries.flatMap(e => (e.sources ?? []).map((/** @type {Sources.Source} */ x) => x.provider)), id: this.#root.id });

        const parts = [
            // Una existente va directamente con su nombre editable; solo la nueva lleva titulo
            ...(entry ? [] : [this.#make('h3', { className: 'section-label', textContent: o.labels.newTitle })]),
            ...rows.map(r => r.node),
            ...(entry && o.panel ? [o.panel(entry)] : []),
            // «Fundir con otro...» al lado de «Guardar»
            ...(details.length ? [] : [this.#make('div', { className: 'campos-fila' }, [ui.save])]),
            // Lo que se usa poco va al final: las fuentes, fundir y borrar
            this.#make('div', { className: 'campos-pie' }, [
                ...(ui.sources ? [this.#make('div', { className: 'campos-orden-campo' }, [this.#make('span', { textContent: 'Fuentes' }), ui.sources])] : []),
                ...(entry ? [this.#make('div', { className: 'campos-fila' }, [...(o.pin === false ? [] : [this.#pinSection(entry)]), ...(o.merge === false ? [] : [this.#mergeSection(entry)]), this.#removeSection(entry)])] : [])
            ]),
            ui.status
        ];
        ui.form.replaceChildren(...parts);
        ui.form.onchange = () => [...Object.values(ui.fields), ...ui.panels].forEach(widget => widget.refresh?.());   // lo heredado depende de otros campos
        // Guardar solo esta activo si hay algo que guardar
        this.#dirty?.dispose();
        this.#dirty = new Dirty({ element: ui.form, button: ui.save, snapshot: () => JSON.stringify(this.#read()) });
        ui.form.hidden = false;
        this.#list.select(entry?.id ?? null);
    }

    /**
     * Unas casillas: para elegir varias de pocas. `list` da las marcadas.
     *
     * @param {{value: string, label: string}[]} choices
     * @param {string[]} chosen
     * @returns {any}
     */
    #checks(choices, chosen) {
        const boxes = choices.map(c => this.#make('input', { type: 'checkbox', value: c.value, checked: chosen.includes(c.value) }));
        const widget = this.#make('div', { className: 'campos-casillas' }, choices.map((c, i) => this.#make('label', {}, [boxes[i], ` ${c.label}`])));
        widget.ordered = true;
        Object.defineProperty(widget, 'list', { get: () => boxes.filter(box => box.checked).map(box => box.value) });
        return widget;
    }

    /** Cancelar: una entrada vuelve a su vista de mostrar, sin lo escrito, y una nueva se cierra */
    #cancel() {
        if (this.#current) { this.#open(this.#current); return; }
        this.#ui.form.hidden = true;
        this.#list.select(null);
    }

    /**
     * «Fundir con otro...»: un boton pequeño que abre una ventana flotante con un cuadro que filtra las demas entradas. Al elegir una se pide
     * confirmacion (`#merge`), que es quien avisa de lo que pasa.
     *
     * @param {any} entry
     * @returns {HTMLElement}
     */
    #mergeSection(entry) {
        const button = Elements.button(this.#document, { text: 'Fundir con otro...' });
        button.addEventListener('click', async () => {
            const rest = this.#entries.filter(e => e.id !== entry.id);
            const others = this.#options.mergeChoices?.(entry, rest) ?? this.#mergeChoices(entry, rest);
            let picked = null;
            await Floating.dialog({
                document: this.#document, title: '', doneLabel: null,
                body: finish => {
                    const combo = Floating.combo({
                        document: this.#document, choices: () => others, placeholder: 'Fundir con...', emptyText: 'No hay otras.',
                        onPick: value => { picked = value; finish(true); }
                    });
                    return [combo.box, combo.options];
                }
            });
            if (picked) await this.#merge(picked);
        });
        return button;
    }

    /**
     * Con que se puede fundir una entrada: las demas por parecido a ella (con la busqueda tolerante de `TextSearch`, que el nucleo no tiene) y, a igual
     * parecido, por orden alfabetico (`Duplicates.rank`). Al lado de cada una, los grupos en los que esta (su club), para distinguir dos que se llaman igual.
     *
     * @param {any} entry
     * @param {any[]} rest Las demas
     * @returns {{value: string, label: string}[]}
     */
    #mergeChoices(entry, rest) {
        const { entries = [], memberships = [] } = this.#above ?? {};
        const nameOf = (/** @type {any} */ group) => this.#names.get(group.id) ?? '';
        return Duplicates.rank(entry, rest, { shown: e => this.#titleOf(e), similarity: MasterEditorView.similarity }).map(e => {
            const where = Duplicates.groupsOf(e.id, entries, memberships, nameOf);
            return { value: e.id, label: where.length ? `${this.#titleOf(e)} (${where.join(', ')})` : this.#titleOf(e) };
        });
    }

    /**
     * @param {string} a
     * @param {string} b
     * @returns {number} Cuanto se parecen dos nombres, de 0 (nada) a 1 (iguales): la busqueda tolerante en los dos sentidos, que una sola mira que esten las palabras de una
     */
    static similarity(a, b) {
        const scores = [TextSearch.score(a, b), TextSearch.score(b, a)].filter(score => score !== null);
        return scores.length ? 1 / (1 + Math.min(...scores)) : 0;
    }

    /**
     * Mantenimiento: «Buscar duplicados». Lo que se funde solo (la misma fuente, o lo idéntico con las mismas pertenencias) se enseña y se funde al aceptar; el resto se
     * propone y se decide con «Fundir con otro...» en cada ficha (`Duplicates`).
     *
     * @returns {HTMLElement}
     */
    #duplicatesSection() {
        const button = Elements.button(this.#document, { text: 'Buscar duplicados' });
        const note = this.#make('p', { className: 'calendario-nota', role: 'status' });
        button.addEventListener('click', async () => {
            note.textContent = '';
            try {
                await this.#renderList();
                const { auto, proposals } = Duplicates.find(this.#entries, this.#above?.memberships ?? []);
                if (!auto.length && !proposals.length) { note.textContent = 'No hay duplicados.'; return; }
                const accepted = await Floating.dialog({
                    document: this.#document, title: 'Duplicados', doneLabel: auto.length ? `Fundir ${auto.length}` : null, cancelLabel: auto.length ? 'Cancelar' : 'Cerrar',
                    body: () => [
                        ...(auto.length ? [this.#make('h4', { textContent: `Se funden solos (${auto.length})` }), this.#groupList(auto)] : []),
                        ...(proposals.length ? [this.#make('h4', { textContent: `Se proponen, sin fundir (${proposals.length})` }),
                            this.#make('p', { className: 'calendario-nota', textContent: 'Lo decides tú con «Fundir con otro...» en la ficha: el mismo nombre no basta.' }), this.#groupList(proposals)] : [])
                    ]
                });
                if (!accepted || !auto.length) { note.textContent = proposals.length ? `${proposals.length} propuestas sin fundir.` : ''; return; }
                // Se cuentan antes de fundir: despues los que se van ya no tienen nombre
                const lines = auto.map(group => this.#describeGroup(group, true));
                const done = await Duplicates.mergeAll(this.#editor, auto);
                await (this.#options.onChange?.() ?? Promise.resolve());
                await this.refresh();
                note.textContent = `Fundidas ${done.reduce((n, d) => n + d.merged.length, 0)} entradas en ${done.length}: ${lines.join('; ')}.`
                    + (proposals.length ? ` ${proposals.length} propuestas sin fundir.` : '');
            } catch (e) {
                note.textContent = /** @type {Error} */ (e).message;
            }
        });
        return this.#make('div', { className: 'campos-fila campos-mantenimiento' }, [button, note]);
    }

    /**
     * @param {Duplicates.Group[]} groups
     * @returns {HTMLElement} Una linea por grupo: quien se queda, quienes se van y por que
     */
    #groupList(groups) {
        return this.#make('ul', { className: 'campos-miembros' }, groups.map(group => this.#make('li', { textContent: this.#describeGroup(group) })));
    }

    /**
     * @param {{reason: string, keep: string, via: Duplicates.Link[], ids?: string[], merged?: string[]}} group
     * @param {boolean} [short] Sin los grupos de cada uno
     * @returns {string} `Club B (Club 1) <- Club B (Club 2): misma fuente osm way/1`
     */
    #describeGroup(group, short = false) {
        const { entries = [], memberships = [] } = this.#above ?? {};
        const nameOf = (/** @type {any} */ g) => this.#names.get(g.id) ?? '';
        const label = (/** @type {string} */ id) => {
            const where = short ? [] : Duplicates.groupsOf(id, entries, memberships, nameOf);
            return `«${this.#names.get(id) ?? id}»${where.length ? ` (${where.join(', ')})` : ''}`;
        };
        const why = group.via.map(link => ({
            sameSource: `misma fuente ${link.provider} ${link.ref}`, identical: 'idénticas, con las mismas pertenencias',
            sameName: 'mismo nombre', sameValue: 'mismo teléfono o correo'
        })[link.reason]).filter((x, i, all) => all.indexOf(x) === i).join(', ');
        const gone = (group.merged ?? group.ids?.filter(id => id !== group.keep) ?? []).map(label).join(', ');
        return `${label(group.keep)} ← ${gone}: ${why}`;
    }

    /**
     * La chincheta, solo a mano: lo que protege lo dice la politica de borrado de la aplicacion (por defecto, un borrado en cascada no se lo lleva aunque se quede sin
     * nada). Dice si esta puesta y, pulsada, la pone o la quita.
     *
     * @param {any} entry
     * @returns {HTMLElement}
     */
    #pinSection(entry) {
        const pinned = this.#editor.isPinned(entry);
        const button = Elements.button(this.#document, { text: pinned ? '📌 Fijada' : 'Fijar' });
        button.title = pinned ? 'Fijada: lo que protege la chincheta no se va con otro borrado. Pulsa para quitarla' : 'Pulsa para fijarla y que otro borrado no se la lleve';
        button.setAttribute('aria-pressed', String(pinned));
        button.addEventListener('click', async () => {
            try {
                const saved = await this.#editor.save(entry.id, { pinned: !pinned });
                await this.#reopen(saved.id, pinned ? 'Sin fijar.' : 'Fijada.');
            } catch (e) {
                this.#ui.status.textContent = /** @type {Error} */ (e).message;
            }
        });
        return button;
    }

    /**
     * «Borrar»: si algo lo impide (`plan.blocked`: lo que lo enlaza, algo dentro que no se suelta, una chincheta), una ventana lo dice (y que se puede fundir con otro)
     * y no se toca nada. Lo que la politica manda preguntar (`plan.pending`, la regla `ask`) se pregunta de una en una (`AskEach`: Sí, No, Sí a todos, No a todos, Cancelar),
     * y como cada contestacion puede cambiar lo que se va, se vuelve a pedir el plan con las decisiones hasta que no quede nada por preguntar. Con `plan.confirm === 'each'`
     * se pregunta tambien por cada entrada que se va (la ultima es la que se borra: un «No» ahi lo deja todo como estaba) y no hay resumen al final, porque cada
     * pregunta ya es la confirmacion; con `'once'` queda la confirmacion con el resumen. Cancelar en cualquier punto no toca nada.
     *
     * @param {any} entry
     * @returns {HTMLElement}
     */
    #removeSection(entry) {
        const button = Elements.button(this.#document, { text: this.#options.labels.remove });
        button.addEventListener('click', async () => {
            const name = this.#titleOf(entry);
            const { labels, removeQuestion } = this.#options;
            try {
                // Lo que no se borra, se quita: una pantalla puede decir que pasa (`removeQuestion`) y la ventana no avisa de lo que enlaza
                /** @type {Record<string, boolean> | null} */
                let decisions = {};
                if (removeQuestion) {
                    if (!await Floating.confirm({ document: this.#document, title: `¿${labels.remove} «${name}»?`, question: removeQuestion, doneLabel: labels.remove })) return;
                } else {
                    decisions = await this.#decideRemoval(entry, name);
                    if (!decisions) return;
                }
                await this.#editor.remove(entry.id, decisions);
                await (this.#options.onChange?.() ?? Promise.resolve());
                this.#current = null;
                await this.#renderList();
                this.#ui.form.hidden = true;
                this.#list.select(null);
            } catch (e) {
                this.#ui.status.textContent = /** @type {Error} */ (e).message;
            }
        });
        return button;
    }

    /**
     * Las preguntas de un borrado hasta tener un plan sin nada por decidir.
     *
     * @param {any} entry
     * @param {string} name
     * @returns {Promise<Record<string, boolean> | null>} Las decisiones por id; `null`, no se borra
     */
    async #decideRemoval(entry, name) {
        const document = this.#document;
        /** @type {Record<string, boolean>} */
        const decisions = {};
        let plan = await this.#editor.plan(entry.id);
        if (plan.blocked.length) {
            await Floating.confirmRemove({ document, name, blocking: plan.blocked, carried: [] });
            return null;
        }
        /** @type {boolean | null} Lo que se contesto con un «a todos»: lo que aparezca despues se contesta igual */
        let sticky = null;
        const kindName = (/** @type {string} */ kind) => MasterEditorView.KIND_NAMES[kind] ?? kind;
        const describe = (/** @type {{kind: string, id: string, name?: string}} */ item) => `«${this.#names.get(item.id) ?? item.name ?? item.id}» (${kindName(item.kind)})`;
        for (;;) {
            const each = plan.confirm === 'each';
            // Lo que se pregunta ahora: lo pendiente y, uno por uno, lo que se va (sin la propia entrada, que es la ultima y se pregunta aparte)
            const todo = [...plan.pending.map(p => ({ ...p, goes: false })), ...(each ? plan.goes.map(g => ({ ...g, goes: true })) : [])]
                .filter(item => decisions[item.id] === undefined && item.id !== entry.id);
            if (!todo.length) break;
            const answers = sticky === null
                ? await this.#askEach({ items: todo, describe, title: `¿Borrar «${name}»?`, onAll: value => { sticky = value; } })
                : todo.map(() => /** @type {boolean} */ (sticky));
            if (!answers) return null;
            todo.forEach((item, i) => { decisions[item.id] = answers[i]; });
            plan = await this.#editor.plan(entry.id, decisions);
            if (plan.blocked.length) {
                await Floating.confirmRemove({ document, name, blocking: plan.blocked, carried: [] });
                return null;
            }
        }
        if (plan.confirm === 'each') {
            // La propia entrada, la ultima: sin ella no hay nada que borrar
            const [ok] = await this.#askEach({ items: [{ kind: plan.root.kind, id: entry.id, name }], describe, title: `¿Borrar «${name}»?` }) ?? [];
            return ok ? decisions : null;
        }
        const others = plan.goes.filter(g => g.id !== entry.id);
        const question = `${others.length ? `Se borra con: ${others.map(describe).join(', ')}. ` : ''}No se puede deshacer.`;
        return await Floating.confirm({ document, title: `¿Borrar «${name}»?`, question, doneLabel: 'Borrar' }) ? decisions : null;
    }

    /** El `<wax-ask-each>` de esta pantalla: se hace la primera vez que hace falta, y Atras lo cancela
     * @type {HTMLElement & {ask: (items: any[]) => Promise<boolean[] | null>} | null} */
    #asker = null;

    /**
     * Pregunta por cada cosa, una a una, en el `<wax-ask-each>` (lib/webawesome-extras: la pagina carga los elementos).
     *
     * @param {object} options
     * @param {any[]} options.items
     * @param {(item: any) => string} options.describe Como se nombra cada una en la pregunta
     * @param {string} options.title
     * @param {(value: boolean) => void} [options.onAll] Se llama si se contesta «a todos», con lo contestado: para seguir contestando igual a lo que se pregunte despues
     * @returns {Promise<boolean[] | null>} Lo contestado por cada una (`true` es el verbo en positivo); `null` si se cancelo
     */
    async #askEach({ items, describe, title, onAll = () => {} }) {
        if (!this.#asker) {
            this.#asker = /** @type {any} */ (this.#document.createElement('wax-ask-each'));
            this.#document.body.append(this.#asker);
            BackClose.bind(this.#asker);
            await customElements.whenDefined('wax-ask-each');   // lo define el autocargador cuando lo ve en la pagina
        }
        const asker = /** @type {any} */ (this.#asker);
        Object.assign(asker, { label: title, question: '¿Borrar', describe });
        const heard = (/** @type {CustomEvent} */ event) => onAll(event.detail.value);
        asker.addEventListener('wax-all', heard);
        try {
            return await asker.ask(items);
        } finally {
            asker.removeEventListener('wax-all', heard);
        }
    }

    /** @returns {Record<string, any>} Lo escrito en el formulario */
    #read() {
        /** @type {Record<string, any>} */
        const values = {};
        for (const [key, input] of Object.entries(this.#ui.fields)) {
            // Lo que se ve heredado no es suyo: va vacio, y vacio es no tener nada
            const value = this.#ui.inheriting.has(key) ? '' : input.ordered ? [...input.list] : input.multiple ? [...input.selectedOptions].map(/** @param {HTMLOptionElement} o */ o => o.value) : typeof input.checked === 'boolean' ? input.checked : input.value;
            // «following.color»: lo que va dentro de otro objeto de los valores
            const [outer, inner] = key.split('.');
            if (inner) values[outer] = { ...values[outer], [inner]: value }; else values[key] = value;
        }
        if (this.#ui.sources) values.sources = this.#ui.sources.sources.map((/** @type {Sources.Source} */ source) => ({ ...source }));
        return { ...values, ...this.#ui.extra };
    }

    /**
     * Lo que un `panel` escribe en el formulario: va a sus campos como si lo hubieran escrito a mano, y lo que no tiene campo se guarda con lo demas.
     *
     * @param {Record<string, any>} values
     */
    #fill(values) {
        const ui = this.#ui;
        for (const [key, value] of Object.entries(values)) {
            const parts = Object.keys(ui.fields).filter(field => field.startsWith(`${key}.`));
            if (ui.fields[key]) ui.fields[key].value = String(value ?? '');
            else if (!parts.length) ui.extra[key] = value;
            for (const field of parts) {
                const part = field.slice(key.length + 1);
                if (part in value) ui.fields[field].value = String(value[part] ?? '');
            }
        }
        ui.form.dispatchEvent(new this.#document.defaultView.Event('change', { bubbles: true }));   // avisa de que ha cambiado, para Guardar
    }

    /** @param {Event} event */
    async #save(event) {
        // Un `panel` puede llevar un formulario dentro, y sus envios llegan hasta aqui: no son de esta entrada
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        try {
            const values = this.#read();
            const saved = this.#current ? await this.#editor.save(this.#current.id, values) : await this.#editor.create(values);
            await this.#reopen(saved.id, 'Guardado.');
        } catch (e) {
            this.#ui.status.textContent = /** @type {Error} */ (e).message;
        }
    }

    /**
     * Un campo que hereda: lo que llega de arriba se ve en gris mientras no se cambie, y lo propio lleva un boton para volver a lo de arriba,
     * que al guardar deja de ser suyo.
     *
     * @param {string} key
     * @param {any} input
     * @param {HTMLElement} row
     * @param {{value: any, from?: string}} under Lo que da `underOf`
     * @param {boolean} own Si ahora tiene lo suyo
     * @returns {HTMLElement}
     */
    #inheriting(key, input, row, under, own) {
        const what = under.from ? `lo de ${under.from}` : 'lo de por defecto';
        const back = Elements.button(this.#document, { text: '↺', title: `Volver a ${what}`, label: `Volver a ${what}` });
        const show = (/** @type {boolean} */ inherited) => {
            input.classList.toggle('campos-heredado', inherited);
            back.hidden = inherited;
            if (inherited) this.#ui.inheriting.add(key); else this.#ui.inheriting.delete(key);
        };
        show(!own);
        for (const type of ['input', 'change']) input.addEventListener(type, () => show(false));
        // Avisa como si se hubiera escrito, para que Guardar se entere
        back.addEventListener('click', () => { input.value = String(under.value ?? ''); input.dispatchEvent(new Event('change', { bubbles: true })); show(true); });
        return this.#make('span', { className: 'campos-con-herencia', title: `Si no pones nada, ${what}` }, [row, back]);
    }

    /**
     * El selector de color de Web Awesome (`wa-color-picker`, lib/webawesome): cuadro, tono, hex y las muestras que diga el campo (`swatches`).
     * Se lee y se escribe con `value`, como un cuadro de texto, y avisa con `input` y `change`.
     *
     * @param {{swatches?: string[]}} field
     * @returns {any}
     */
    #colorPicker(field) {
        const picker = this.#make('wa-color-picker', { className: 'campos-color' });
        if (field.swatches?.length) picker.setAttribute('swatches', field.swatches.join('; '));
        return picker;
    }

    /** @param {string} dropId */
    async #merge(dropId) {
        const duplicate = this.#entries.find(e => e.id === dropId);
        if (!this.#current || !duplicate) return;
        const confirm = this.#options.confirm ?? (question => Floating.confirm({ document: this.#document, question, doneLabel: 'Fundir' }));
        if (!await confirm(`Se funde «${this.#titleOf(duplicate)}» en «${this.#titleOf(this.#current)}». El primero desaparece y no se puede deshacer. ¿Seguir?`)) return;
        try {
            const summary = await this.#editor.merge(this.#current.id, dropId);
            await this.#reopen(this.#current.id, `Fundido. ${this.#options.mergedText(summary)}`);
        } catch (e) {
            this.#ui.status.textContent = /** @type {Error} */ (e).message;
        }
    }

    /** Despues de un cambio la pagina vuelve a leer lo suyo y la entrada se queda abierta, con lo que ha quedado guardado */
    async #reopen(id, message) {
        await (this.#options.onChange?.() ?? Promise.resolve());
        await this.#renderList(id);
        await this.#open(this.#entries.find(e => e.id === id) ?? null);
        this.#ui.status.textContent = message;
    }
}

/**
 * @typedef {object} MasterEditorView.Options
 * @property {MasterEditor} editor Quien valida y escribe
 * @property {HTMLElement} element Donde se dibuja
 * @property {Partial<typeof MasterEditorView.LABELS & {search: string, new: string}>} [labels] Por si alguna pantalla los quiere distintos; `search` (lo que dice la caja de busqueda) y `new` (el boton) no tienen texto aqui: sin ellos los pone el idioma de la pagina (webawesome-extras)
 * @property {{key: string, label: string, typeLabel?: string, type?: 'text' | 'textarea' | 'select' | 'multi' | 'checks' | 'panel' | 'values' | 'color' | 'number' | 'boolean', edit?: (entry: any | null, form: MasterEditorView.Form) => HTMLElement, show?: (entry: any) => HTMLElement | null, swatches?: string[], empty?: string, row?: string, narrow?: boolean, details?: boolean, display?: (value: any, context: any) => any, create?: (name: string) => Promise<string>, title?: string, when?: (entry: any | null, context: any) => boolean, addLabel?: string, editLabel?: string, preferredLabel?: string, valueFrom?: (entry: any, context: any) => any, inherits?: boolean, fallback?: (entry: any, context: any) => any, preferred?: (entry: any, context: any) => string[], placeholder?: (entry: any | null, context: any) => string, choices?: (context: any) => Promise<{value: string, label: string}[]> | {value: string, label: string}[]}[]} fields
 * @property {(entry: any, context: any) => string} [titleOf] Como se llama en la lista, si no como se lee (`OrganizationsEntry.shownNames`); el dibujito es el de su rol
 * @property {(entry: any, context: any) => string | undefined} [noteOf] La nota de la linea
 * @property {() => Promise<any>} [context] Lo que hace falta para los nombres y las listas (las organizaciones de un equipo), cada vez que se lee
 * @property {() => Promise<{key: string, label: string, choices: {value: string, label: string}[]}[]>} [askOnNew] Lo que se pregunta en una ventana antes de un alta, y no esta en la ficha
 * @property {(entry: any) => string} [searchOf] Por lo que se busca en la lista; por defecto, `titleOf`
 * @property {(entry: any, others: any[]) => {value: string, label: string}[]} [mergeChoices] Con que se puede fundir, si no son los demas por su nombre
 * @property {(summary: any) => string} [mergedText] Lo que se dice al fundir, a partir de lo que cambio
 * @property {boolean} [merge] Con `false`, no se ofrece fundir
 * @property {boolean} [duplicates] Con `false`, no sale «Buscar duplicados» (la busqueda de lo que se funde solo, y las propuestas)
 * @property {boolean} [pin] Con `false`, no se ofrece la chincheta
 * @property {(entry: any, context: any) => boolean} [fadedOf] Las que salen tachadas y palidas en la lista (una cuenta inactiva)
 * @property {string} [removeQuestion] Lo que se pregunta al quitar, si no es un borrado: sin la ventana de lo que enlaza; el nombre del boton es `labels.remove`
 * @property {(entry: any) => HTMLElement} [panel] Algo mas que enseñar en la ficha de una entrada ya guardada, como sus pertenencias (`MembersView`)
 * @property {() => Promise<void>} [onChange] Que hacer cuando cambia algo: la pagina vuelve a leer lo suyo
 * @property {(question: string) => boolean | Promise<boolean>} [confirm] Por defecto, la ventana de `Floating.confirm`
 * @property {Document} [document]
 * @property {{labels: {all: string, following: string, related: string, allCompetitions: string}, idsOf: (entry: any, context: any) => string[]}} [relations]
 *   Filtros de arriba (lo que sigues y la competicion): `idsOf` da los equipos de una entrada (un equipo, el suyo; un club, los suyos) y `context()` tiene que dar
 *   `relations` (`MasterEditorView.Relations`)
 */

/**
 * Lo que un campo `panel` ve del formulario (un `panel` va en una columna al lado de los datos, con lo que dan `show` y `edit`): un panel no guarda, escribe en los campos, y es Guardar quien lo guarda todo.
 *
 * @typedef {object} MasterEditorView.Form
 * @property {() => Record<string, any>} read Lo escrito
 * @property {(values: Record<string, any>) => void} write
 */

/**
 * @typedef {object} MasterEditorView.Relations
 * @property {Set<string>} following Los equipos que sigues
 * @property {Set<string>} related Los que sigues y sus rivales (los que comparten algun grupo con uno que sigues)
 * @property {{value: string, label: string, ids: Set<string>}[]} competitions Las competiciones, con los equipos de todos sus grupos
 */

/**
 * Lo que un campo recibe de arriba (`inheritance`): de una organizacion, el color de sus equipos.
 *
 * @typedef {object} MasterEditorView.Inheritance
 * @property {any} value Lo que vale arriba
 * @property {string} from De quien, como se lee
 * @property {boolean} own Si la entrada tiene lo suyo, que manda
 */
