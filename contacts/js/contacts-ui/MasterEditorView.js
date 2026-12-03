// The tabs for organizations and teams: the list on one side and on the other the form with what is yours, the sources (all of them, in a list edited in a floating window),
// creating a new one and merging a duplicate. It is the same screen for both: each brings its own fields. It paints and collects the clicks; the one that validates
// and writes is the `MasterEditor` it is given (`editor`), so it does not know where the data comes from.
//
// It is drawn inside `element`, asking nothing of the page; it needs `TextSearch`, `Sources`, `Floating`, `SourcesField`, `DetailsBlock`, `Elements`, and `<wax-combobox>`, `<wax-ask-each>`, `<wax-list-manager>` (lib/webawesome-extras) and `Dirty` (lib/forms).

import { TextSearch } from 'pimpinela-contacts/text/TextSearch.js';
import { Sources } from 'pimpinela-core/Sources.js';
import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Membership } from '../contacts/Membership.js';
import { Duplicates } from '../contacts/Duplicates.js';
import { StoreQuery } from 'pimpinela-core/StoreQuery.js';
import { Dirty } from 'pimpinela-contacts/forms/Dirty.js';
import { Elements } from './Elements.js';
import { BackClose } from 'pimpinela-contacts/history/BackClose.js';
import { Floating } from './Floating.js';
import { DetailsBlock } from './DetailsBlock.js';
import { SourcesField } from './SourcesField.js';
import { ValueListField } from './ValueListField.js';
import { EntryList } from './EntryList.js';
/** @import { MasterEditor } from '../contacts/MasterEditor.js' */

export class MasterEditorView {
    /** The texts: the same for anything */
    /** What each kind is called when asking about it */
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

    /** @type {any | null} The open entry; null if it is new */
    #current = null;

    /** @type {any[]} */
    #entries = [];

    /** @type {any} What `options.context` gave last time, for the names and the lists */
    #context = {};

    /** @type {MasterEditorView.Above | undefined} Where what is inherited climbs, read from the editor's repository if some field inherits */
    #above;

    /** How each entry is read, by its id
     * @type {Map<string, string>} */
    #names = new Map();

    /** @type {{view: string, competition: string}} What the selectors above filter */
    #filter = { view: '', competition: '' };

    /** Whether the initial value of the «Ver» selector was already set (the first time, depending on whether there are followed teams or not) */
    #filterStarted = false;

    /** The `<wax-list-manager>` (lib/webawesome-extras: the page loads the elements)
     * @type {HTMLElement & {items: any[], query: string, select: (key: string | null) => void}} */
    #list;

    /** Whether the open form has changed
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
     * Whether an entry passes the filters above, according to the teams it relates to: a team is its own, a club is its own ones.
     *
     * @param {string[]} ids The entry's teams
     * @param {{view?: string, competition?: string}} filter `view`: `following` (the ones you follow) or `related` (the ones you follow and their rivals); `competition`: one of those in `relations`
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
     * What a field carries when opened: what its `valueFrom` says and, if it has none, what the entry has under its key.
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
     * What a field that inherits (`inherits`) would be worth without its own: the first thing someone above says, climbing through `memberOf` (`context.above`), and if
     * nobody says anything, that of its kind (`fallback`). Above it is read with the same `valueFrom`: it works the same for the address, the color or anything else.
     *
     * @param {{key: string, inherits?: boolean, valueFrom?: (entry: any, context: any) => any, fallback?: (entry: any, context: any) => any}} field
     * @param {any | null} entry
     * @param {MasterEditorView.Above | undefined} above
     * @param {any} context
     * @returns {{value: any, from?: string} | undefined} `from`: the name of whoever says it; without it, it is that of its kind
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

    /** Draws the screen and paints the list */
    async start() {
        const o = this.#options;
        const ui = this.#ui;
        // Whatever changes in the entries or their memberships, whoever writes it, paints the list again: the name of one may depend on another
        this.#editor.repo.changes?.addEventListener('change', () => this.#listLater());
        // The filters above: what you follow and the competition (only if the screen knows how to relate each entry to its teams)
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
        // webawesome-extras' autoloader defines the element when it sees it on the page, a moment later: until then it has no `select`
        await customElements.whenDefined('wax-list-manager');
        await this.#renderList();
    }

    /** Several writes in a row, only once */
    #listScheduled = false;

    #listLater() {
        if (this.#listScheduled) return;
        this.#listScheduled = true;
        setTimeout(() => { this.#listScheduled = false; this.#renderList(); }, 0);
    }

    /** Reads again what is there (after undoing, for example): the list and, if it still exists, the open entry */
    async refresh() {
        await this.#renderList();
        const entry = this.#current ? this.#entries.find(e => e.id === this.#current.id) : null;
        if (entry) await this.#open(entry);
        else if (this.#current) { this.#current = null; this.#ui.form.hidden = true; this.#list.select(null); }
    }

    /**
     * @param {string} id Opens that entry, which may be new: the list is read again
     */
    async open(id) {
        await this.#renderList();
        await this.#open(this.#entries.find(e => e.id === id) ?? null);
    }

    /** @param {string} [also] One that has to show even if the filter leaves it out: the one just saved */
    async #renderList(also) {
        this.#entries = await this.#editor.list();
        this.#context = await this.#options.context?.() ?? {};
        // All of them and their memberships: from there come what each one inherits and the name it is read by
        const [entries, memberships] = await Promise.all(['entries', 'memberships'].map(kind => StoreQuery.all(this.#editor.repo.storeOf(kind))));
        this.#above = { entries, memberships };
        this.#names = OrganizationsEntry.shownNames(entries, memberships);
        const relations = this.#options.relations && this.#context.relations;
        if (relations) this.#syncFilters(relations);
        // The open one always shows, even if the filter leaves it out: a newly created one is not followed, and otherwise it would look as if it had not been saved
        const filtered = relations ? this.#entries.filter(e => e.id === this.#current?.id || e.id === also || MasterEditorView.matches(this.#options.relations.idsOf(e, this.#context), this.#filter, relations)) : this.#entries;
        const visible = TextSearch.filter(filtered, this.#list.query, e => this.#options.searchOf?.(e) ?? this.#titleOf(e));
        const o = this.#options;
        this.#list.items = (visible.map(e => ({ ...EntryList.itemOf(e, this.#names, this.#options.noteOf ? { note: this.#options.noteOf(e, this.#context) } : {}),
            name: `${this.#titleOf(e)}${OrganizationsEntry.isPinned(e) ? ' 📌' : ''}`, ...(o.fadedOf?.(e, this.#context) && { faded: true }) })));
        this.#list.select(this.#current?.id ?? null);
    }

    /**
     * Puts the competitions in their selector and, the first time, the initial value of the other: the ones you follow, if you follow any.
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
    /** @param {any} entry @returns {string} What it is called: what the screen says or, if not, the name it is read by (`OrganizationsEntry.shownNames`) */
    #titleOf(entry) {
        return this.#options.titleOf?.(entry, this.#context) || this.#names.get(entry.id) || entry.id;
    }

    /** @param {any | null} entry null for a new one */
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
        // A field with `when` only shows if the entry meets it (the color and the times, only in a team you follow); those of the same `row` go in one row
        const rows = [];
        // Fields with `details` do not go loose: they are put together in a `DetailsBlock`, in the place of the first one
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
                // A list cannot be shown greyed inside: what is inherited goes below, as long as it has none of its own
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
                else if (f.type !== 'select') input.value = typeof value === 'number' ? String(value) : value ?? '';   // text, like a browser box
                if (f.title) input.title = f.title;
                ui.fields[f.key] = input;
                // A box (wa-input, wa-textarea) and a switch (wa-switch) carry their label inside and go alone; the rest, in a label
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
            // An existing one goes directly with its editable name; only the new one carries a title
            ...(entry ? [] : [this.#make('h3', { className: 'section-label', textContent: o.labels.newTitle })]),
            ...rows.map(r => r.node),
            ...(entry && o.panel ? [o.panel(entry)] : []),
            // «Fundir con otro...» beside «Guardar»
            ...(details.length ? [] : [this.#make('div', { className: 'campos-fila' }, [ui.save])]),
            // What is rarely used goes last: the sources, merge and delete
            this.#make('div', { className: 'campos-pie' }, [
                ...(ui.sources ? [this.#make('div', { className: 'campos-orden-campo' }, [this.#make('span', { textContent: 'Fuentes' }), ui.sources])] : []),
                ...(entry ? [this.#make('div', { className: 'campos-fila' }, [...(o.pin === false ? [] : [this.#pinSection(entry)]), ...(o.merge === false ? [] : [this.#mergeSection(entry)]), this.#removeSection(entry)])] : [])
            ]),
            ui.status
        ];
        ui.form.replaceChildren(...parts);
        ui.form.onchange = () => [...Object.values(ui.fields), ...ui.panels].forEach(widget => widget.refresh?.());   // what is inherited depends on other fields
        // Guardar is only active if there is something to save
        this.#dirty?.dispose();
        this.#dirty = new Dirty({ element: ui.form, button: ui.save, snapshot: () => JSON.stringify(this.#read()) });
        ui.form.hidden = false;
        this.#list.select(entry?.id ?? null);
    }

    /**
     * Some checkboxes: to choose several out of a few. `list` gives the ticked ones.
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

    /** Cancelar: an entry goes back to its display view, without what was written, and a new one is closed */
    #cancel() {
        if (this.#current) { this.#open(this.#current); return; }
        this.#ui.form.hidden = true;
        this.#list.select(null);
    }

    /**
     * «Fundir con otro...»: a small button that opens a floating window with a box that filters the other entries. Choosing one asks for
     * confirmation (`#merge`), which is what warns of what happens.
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
     * What an entry can be merged with: the others by similarity to it (with the tolerant search of `TextSearch`, which the core does not have) and, with equal
     * similarity, in alphabetical order (`Duplicates.rank`). Next to each one, the groups it is in (its club), to tell apart two with the same name.
     *
     * @param {any} entry
     * @param {any[]} rest The others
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
     * @returns {number} How similar two names are, from 0 (nothing) to 1 (the same): the tolerant search both ways, since a single one only checks that the words of one are there
     */
    static similarity(a, b) {
        const scores = [TextSearch.score(a, b), TextSearch.score(b, a)].filter(score => score !== null);
        return scores.length ? 1 / (1 + Math.min(...scores)) : 0;
    }

    /**
     * Maintenance: «Buscar duplicados». What merges by itself (the same source, or the identical with the same memberships) is shown and merged on accepting; the rest is
     * proposed and decided with «Fundir con otro...» on each record (`Duplicates`).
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
                // They are counted before merging: afterwards those that leave no longer have a name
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
     * @returns {HTMLElement} One line per group: who stays, who leaves and why
     */
    #groupList(groups) {
        return this.#make('ul', { className: 'campos-miembros' }, groups.map(group => this.#make('li', { textContent: this.#describeGroup(group) })));
    }

    /**
     * @param {{reason: string, keep: string, via: Duplicates.Link[], ids?: string[], merged?: string[]}} group
     * @param {boolean} [short] Without the groups of each one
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
     * The pin, by hand only: what it protects is said by the application's deletion policy (by default, a cascade deletion does not take it even if it is left with
     * nothing). It says whether it is set and, when pressed, sets or removes it.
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
     * «Borrar»: if something prevents it (`plan.blocked`: what links it, something inside that is not let go, a pin), a window says so (and that it can be merged with another)
     * and nothing is touched. What the policy says to ask (`plan.pending`, the `ask` rule) is asked one by one (`AskEach`: Yes, No, Yes to all, No to all, Cancel),
     * and since each answer can change what goes away, the plan is requested again with the decisions until nothing is left to ask. With `plan.confirm === 'each'`
     * each entry that goes is also asked about (the last one is the one that is deleted: a «No» there leaves everything as it was) and there is no summary at the end, because each
     * question is already the confirmation; with `'once'` the confirmation with the summary remains. Cancel at any point touches nothing.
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
                // What is not deleted is removed: a screen can say what happens (`removeQuestion`) and the window does not warn of what links it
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
     * The questions of a deletion until there is a plan with nothing left to decide.
     *
     * @param {any} entry
     * @param {string} name
     * @returns {Promise<Record<string, boolean> | null>} The decisions by id; `null`, it is not deleted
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
        /** @type {boolean | null} What was answered with an «all»: what appears afterwards is answered the same */
        let sticky = null;
        const kindName = (/** @type {string} */ kind) => MasterEditorView.KIND_NAMES[kind] ?? kind;
        const describe = (/** @type {{kind: string, id: string, name?: string}} */ item) => `«${this.#names.get(item.id) ?? item.name ?? item.id}» (${kindName(item.kind)})`;
        for (;;) {
            const each = plan.confirm === 'each';
            // What is asked now: what is pending and, one by one, what goes away (without the entry itself, which is the last one and is asked separately)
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
            // The entry itself, the last one: without it there is nothing to delete
            const [ok] = await this.#askEach({ items: [{ kind: plan.root.kind, id: entry.id, name }], describe, title: `¿Borrar «${name}»?` }) ?? [];
            return ok ? decisions : null;
        }
        const others = plan.goes.filter(g => g.id !== entry.id);
        const question = `${others.length ? `Se borra con: ${others.map(describe).join(', ')}. ` : ''}No se puede deshacer.`;
        return await Floating.confirm({ document, title: `¿Borrar «${name}»?`, question, doneLabel: 'Borrar' }) ? decisions : null;
    }

    /** The `<wax-ask-each>` of this screen: made the first time it is needed, and Back cancels it
     * @type {HTMLElement & {ask: (items: any[]) => Promise<boolean[] | null>} | null} */
    #asker = null;

    /**
     * Asks about each thing, one by one, in the `<wax-ask-each>` (lib/webawesome-extras: the page loads the elements).
     *
     * @param {object} options
     * @param {any[]} options.items
     * @param {(item: any) => string} options.describe How each one is named in the question
     * @param {string} options.title
     * @param {(value: boolean) => void} [options.onAll] Called if answered «all», with what was answered: to keep answering the same to whatever is asked afterwards
     * @returns {Promise<boolean[] | null>} What was answered for each one (`true` is the verb in the positive); `null` if cancelled
     */
    async #askEach({ items, describe, title, onAll = () => {} }) {
        if (!this.#asker) {
            this.#asker = /** @type {any} */ (this.#document.createElement('wax-ask-each'));
            this.#document.body.append(this.#asker);
            BackClose.bind(this.#asker);
            await customElements.whenDefined('wax-ask-each');   // the autoloader defines it when it sees it on the page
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

    /** @returns {Record<string, any>} What was written in the form */
    #read() {
        /** @type {Record<string, any>} */
        const values = {};
        for (const [key, input] of Object.entries(this.#ui.fields)) {
            // What shows as inherited is not its own: it goes empty, and empty means having nothing
            const value = this.#ui.inheriting.has(key) ? '' : input.ordered ? [...input.list] : input.multiple ? [...input.selectedOptions].map(/** @param {HTMLOptionElement} o */ o => o.value) : typeof input.checked === 'boolean' ? input.checked : input.value;
            // «following.color»: what goes inside another object of the values
            const [outer, inner] = key.split('.');
            if (inner) values[outer] = { ...values[outer], [inner]: value }; else values[key] = value;
        }
        if (this.#ui.sources) values.sources = this.#ui.sources.sources.map((/** @type {Sources.Source} */ source) => ({ ...source }));
        return { ...values, ...this.#ui.extra };
    }

    /**
     * What a `panel` writes into the form: it goes to its fields as if typed by hand, and what has no field is saved with the rest.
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
        ui.form.dispatchEvent(new this.#document.defaultView.Event('change', { bubbles: true }));   // tells that it has changed, for Save
    }

    /** @param {Event} event */
    async #save(event) {
        // A `panel` may carry a form inside, and its submissions reach here: they are not of this entry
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
     * A field that inherits: what comes from above shows in grey while it is not changed, and what is its own carries a button to go back to what is above,
     * which on saving stops being its own.
     *
     * @param {string} key
     * @param {any} input
     * @param {HTMLElement} row
     * @param {{value: any, from?: string}} under What `underOf` gives
     * @param {boolean} own Whether it now has its own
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
        // Tells as if it had been typed, so that Save finds out
        back.addEventListener('click', () => { input.value = String(under.value ?? ''); input.dispatchEvent(new Event('change', { bubbles: true })); show(true); });
        return this.#make('span', { className: 'campos-con-herencia', title: `Si no pones nada, ${what}` }, [row, back]);
    }

    /**
     * Web Awesome's color picker (`wa-color-picker`, lib/webawesome): box, hue, hex and the swatches the field says (`swatches`).
     * It is read and written with `value`, like a text box, and notifies with `input` and `change`.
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

    /** After a change the page reads its own again and the entry stays open, with what has ended up saved */
    async #reopen(id, message) {
        await (this.#options.onChange?.() ?? Promise.resolve());
        await this.#renderList(id);
        await this.#open(this.#entries.find(e => e.id === id) ?? null);
        this.#ui.status.textContent = message;
    }
}

/**
 * @typedef {object} MasterEditorView.Options
 * @property {MasterEditor} editor Whoever validates and writes
 * @property {HTMLElement} element Where it is drawn
 * @property {Partial<typeof MasterEditorView.LABELS & {search: string, new: string}>} [labels] In case a screen wants them different; `search` (what the search box says) and `new` (the button) have no text here: without them the page's language sets them (webawesome-extras)
 * @property {{key: string, label: string, typeLabel?: string, type?: 'text' | 'textarea' | 'select' | 'multi' | 'checks' | 'panel' | 'values' | 'color' | 'number' | 'boolean', edit?: (entry: any | null, form: MasterEditorView.Form) => HTMLElement, show?: (entry: any) => HTMLElement | null, swatches?: string[], empty?: string, row?: string, narrow?: boolean, details?: boolean, display?: (value: any, context: any) => any, create?: (name: string) => Promise<string>, title?: string, when?: (entry: any | null, context: any) => boolean, addLabel?: string, editLabel?: string, preferredLabel?: string, valueFrom?: (entry: any, context: any) => any, inherits?: boolean, fallback?: (entry: any, context: any) => any, preferred?: (entry: any, context: any) => string[], placeholder?: (entry: any | null, context: any) => string, choices?: (context: any) => Promise<{value: string, label: string}[]> | {value: string, label: string}[]}[]} fields
 * @property {(entry: any, context: any) => string} [titleOf] What it is called in the list, otherwise how it is read (`OrganizationsEntry.shownNames`); the icon is that of its role
 * @property {(entry: any, context: any) => string | undefined} [noteOf] The note of the line
 * @property {() => Promise<any>} [context] What is needed for the names and the lists (the organizations of a team), each time it is read
 * @property {() => Promise<{key: string, label: string, choices: {value: string, label: string}[]}[]>} [askOnNew] What is asked in a window before creating, and is not on the record
 * @property {(entry: any) => string} [searchOf] What the list is searched by; by default, `titleOf`
 * @property {(entry: any, others: any[]) => {value: string, label: string}[]} [mergeChoices] What it can be merged with, if not the others by their name
 * @property {(summary: any) => string} [mergedText] What is said on merging, from what changed
 * @property {boolean} [merge] With `false`, merging is not offered
 * @property {boolean} [duplicates] With `false`, «Buscar duplicados» does not show (the search for what merges by itself, and the proposals)
 * @property {boolean} [pin] With `false`, the pin is not offered
 * @property {(entry: any, context: any) => boolean} [fadedOf] Those shown struck through and pale in the list (an inactive account)
 * @property {string} [removeQuestion] What is asked on removing, if it is not a deletion: without the window about what links it; the name of the button is `labels.remove`
 * @property {(entry: any) => HTMLElement} [panel] Something more to show on the record of an already saved entry, like its memberships (`MembersView`)
 * @property {() => Promise<void>} [onChange] What to do when something changes: the page reads its own again
 * @property {(question: string) => boolean | Promise<boolean>} [confirm] By default, the `Floating.confirm` window
 * @property {Document} [document]
 * @property {{labels: {all: string, following: string, related: string, allCompetitions: string}, idsOf: (entry: any, context: any) => string[]}} [relations]
 *   Filters above (what you follow and the competition): `idsOf` gives the teams of an entry (a team, its own; a club, its own ones) and `context()` has to give
 *   `relations` (`MasterEditorView.Relations`)
 */

/**
 * What a `panel` field sees of the form (a `panel` goes in a column beside the data, with what `show` and `edit` give): a panel does not save, it writes into the fields, and it is Save that saves everything.
 *
 * @typedef {object} MasterEditorView.Form
 * @property {() => Record<string, any>} read What was written
 * @property {(values: Record<string, any>) => void} write
 */

/**
 * @typedef {object} MasterEditorView.Relations
 * @property {Set<string>} following The teams you follow
 * @property {Set<string>} related The ones you follow and their rivals (those that share some group with one you follow)
 * @property {{value: string, label: string, ids: Set<string>}[]} competitions The competitions, with the teams of all their groups
 */

/**
 * What a field receives from above (`inheritance`): from an organization, the color of its teams.
 *
 * @typedef {object} MasterEditorView.Inheritance
 * @property {any} value What it is worth above
 * @property {string} from From whom, as it is read
 * @property {boolean} own Whether the entry has its own, which rules
 */
