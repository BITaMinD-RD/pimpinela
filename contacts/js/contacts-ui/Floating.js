// What the floating windows of the editors share (sites, sources, merge): the window with «Hecho» and «Cancelar», and a box that filters what
// is offered as you type. It imports `TextSearch` (the application's tolerant search) and `BackClose` (lib/history), and needs Web Awesome loaded (lib/webawesome, the `wa-dialog`) and `WaxCombobox.js` (lib/webawesome-extras). It is drawn with the `document` it is given.

import { TextSearch } from 'pimpinela-contacts/text/TextSearch.js';
import { BackClose } from 'pimpinela-contacts/history/BackClose.js';
import { Elements } from './Elements.js';

export class Floating {
    /**
     * @param {{value: string, label: string}[]} choices
     * @param {string[]} [preferredIds] The ones that go first, in this order (the club's, for a team)
     * @returns {{preferred: {value: string, label: string}[], others: {value: string, label: string}[]}}
     */
    static orderChoices(choices, preferredIds = []) {
        const first = new Set(preferredIds);
        return {
            preferred: preferredIds.map(id => choices.find(c => c.value === id)).filter(/** @returns {c is {value: string, label: string}} */ c => Boolean(c)),
            others: choices.filter(c => !first.has(c.value))
        };
    }

    /**
     * What is offered when typing: those that match what was typed (ignoring case and accents and forgiving typos, like `TextSearch`),
     * the preferred ones first and then the others. With nothing typed, all of them.
     *
     * @param {{value: string, label: string}[]} choices
     * @param {string[]} preferredIds
     * @param {string} query
     * @returns {{preferred: {value: string, label: string}[], others: {value: string, label: string}[]}}
     */
    static searchChoices(choices, preferredIds, query) {
        const { preferred, others } = Floating.orderChoices(choices, preferredIds);
        if (!query.trim()) return { preferred, others };
        const match = (/** @type {{value: string, label: string}[]} */ group) => TextSearch.filter(group, query, c => c.label);
        return { preferred: match(preferred), others: match(others) };
    }

    /**
     * @param {Document} document
     * @param {string} tag
     * @param {Record<string, any>} [props]
     * @param {(Node | string)[]} [children]
     * @returns {any}
     */
    static #make(document, tag, props = {}, children = []) {
        const element = document.createElement(tag);
        Object.assign(element, props);
        element.append(...children);
        return element;
    }

    /**
     * Paints an ordered list in `ol`: the first one, with a star, each with its buttons to move it up, down and remove it. Each change
     * is made on `items` and paints again.
     *
     * @template T
     * @param {object} options
     * @param {Document} options.document
     * @param {HTMLElement} options.ol
     * @param {T[]} options.items
     * @param {(item: T) => string} options.labelOf
     * @param {string} options.empty What it says if there are none
     * @param {() => void} [options.after] What else has to be repainted
     * @returns {() => void} Whoever repaints it
     */
    static paintList({ document, ol, items, labelOf, empty, after = () => {} }) {
        const make = (/** @type {string} */ tag, /** @type {Record<string, any>} */ props, /** @type {(Node | string)[]} */ children) => Floating.#make(document, tag, props, children);
        const paint = () => {
            const button = (/** @type {string} */ text, /** @type {string} */ title, /** @type {() => void} */ action) => {
                const b = Elements.button(document, { text, title, label: title });
                b.addEventListener('click', action);
                return b;
            };
            ol.replaceChildren(...(items.length ? items.map((item, i) => make('li', { className: i === 0 ? 'principal' : '' }, [
                make('span', { textContent: `${i === 0 ? '★ ' : ''}${labelOf(item)}` }, []),
                ...(i > 0 ? [button('↑', 'Subir', () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; paint(); })] : []),
                ...(i < items.length - 1 ? [button('↓', 'Bajar', () => { [items[i + 1], items[i]] = [items[i], items[i + 1]]; paint(); })] : []),
                button('×', 'Quitar', () => { items.splice(i, 1); paint(); })
            ])) : [make('li', { className: 'calendario-nota', textContent: empty }, [])]));
            after();
        };
        return paint;
    }

    /**
     * The «Borrar» window: if something links the entry (`blocking`), it says so, that it can be merged with another, and only lets you close; otherwise it asks
     * for confirmation, and says what goes with it (`carried`).
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.name What the thing being deleted is called
     * @param {{count: number, one: string, many: string}[]} options.blocking What links it; empty, it can be deleted
     * @param {{count: number, one: string, many: string}[]} [options.carried] What is deleted with it
     * @param {boolean} [options.canMerge] Whether it can be merged with another (it is said when warning of what links it)
     * @returns {Promise<boolean>} Whether the deletion was confirmed
     */
    static async confirmRemove({ document, name, blocking, carried = [], canMerge = true }) {
        const make = (/** @type {string} */ tag, /** @type {Record<string, any>} */ props) => Floating.#make(document, tag, props, []);
        const list = (/** @type {{count: number, one: string, many: string}[]} */ refs) => refs.map(r => `${r.count} ${r.count === 1 ? r.one : r.many}`).join(', ');
        if (blocking.length) {
            await Floating.dialog({
                document, title: `No se puede borrar «${name}»`, doneLabel: null, cancelLabel: 'Cerrar',
                body: () => [make('p', { textContent: `Lo enlazan: ${list(blocking)}.${canMerge ? ' Se puede fundir con otro.' : ''}` })]
            });
            return false;
        }
        const question = `${carried.length ? `Se borra con: ${list(carried)}. ` : ''}No se puede deshacer.`;
        return Floating.confirm({ document, title: `¿Borrar «${name}»?`, question, doneLabel: 'Borrar' });
    }

    /**
     * The confirmation window for any deletion or change that cannot be undone: the question and «Aceptar» / «Cancelar». It is the same
     * window as `confirmRemove` (which uses it), so that everything is confirmed the same way.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.question What is going to be done and, if it cannot be undone, that it cannot
     * @param {string} [options.title] Empty, no title
     * @param {string} [options.doneLabel]
     * @param {string} [options.cancelLabel]
     * @returns {Promise<boolean>} Whether it was confirmed
     */
    static confirm({ document, question, title = '', doneLabel = 'Aceptar', cancelLabel = 'Cancelar' }) {
        return Floating.dialog({
            document, title, doneLabel, cancelLabel,
            body: () => [Floating.#make(document, 'p', { textContent: question })]
        });
    }

    /**
     * Add something to a relationship: choose one of those that exist or, if it is not there, create it with what has been typed.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.title
     * @param {{value: string, label: string}[]} options.choices
     * @param {{label: string, create: (name: string) => Promise<string>}[]} [options.creators] One button for each new thing that can be created; each creates with that name and gives its id
     * @param {Node[]} [options.extra] What is asked in addition, like a role
     * @param {string} [options.placeholder]
     * @returns {Promise<string | null>} The chosen or the created one; `null`, nothing
     */
    static async pickOrCreate({ document, title, choices, creators = [], extra = [], placeholder = 'Elige uno o escribe el nombre de uno nuevo...' }) {
        /** @type {string | null} */
        let chosen = null;
        await Floating.dialog({
            document, title, doneLabel: null,
            body: finish => {
                const combo = Floating.combo({ document, choices: () => choices, placeholder, onPick: value => { chosen = value; finish(true); } });
                const status = document.createElement('p');
                status.className = 'calendario-nota';
                const buttons = document.createElement('div');
                buttons.className = 'campos-fila';
                buttons.append(...creators.map(({ label, create }) => {
                    const button = Elements.button(document, { text: label });
                    button.addEventListener('click', async () => {
                        const name = combo.box.value.trim();
                        if (!name) { status.textContent = 'Escribe primero el nombre.'; return; }
                        try {
                            chosen = await create(name);
                            finish(true);
                        } catch (e) {
                            status.textContent = /** @type {Error} */ (e).message;
                        }
                    });
                    return button;
                }));
                return [...extra, combo.box, combo.options, ...(creators.length ? [buttons, status] : [])];
            }
        });
        return chosen;
    }

    /**
     * A few questions in a window: each is chosen from a list, and can be left unchosen.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.title
     * @param {{key: string, label: string, choices: {value: string, label: string}[]}[]} options.fields
     * @returns {Promise<Record<string, string> | null>} What was chosen, by `key`; `null`, cancelled
     */
    static async ask({ document, title, fields }) {
        const boxes = fields.map(field => ({ ...field, box: Elements.combobox(document, { choices: field.choices, value: '', emptyLabel: '(ninguno)', emptyText: 'Ningún resultado.' }) }));
        const accepted = await Floating.dialog({
            document, title,
            body: () => boxes.map(({ label, box }) => {
                const row = document.createElement('label');
                row.append(`${label} `, box);
                return row;
            })
        });
        return accepted ? Object.fromEntries(boxes.filter(({ box }) => box.value).map(({ key, box }) => [key, box.value])) : null;
    }

    /**
     * A floating window (a Web Awesome `wa-dialog`, lib/webawesome) with its title, what it holds and the accept and cancel buttons. Only accept calls
     * `accept`, which is what applies the changes. Each button finishes by itself; Esc, clicking outside and Back (BackClose) cancel.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.title Empty, no title
     * @param {(finish: (accepted: boolean) => void) => Node[]} options.body What it holds; `finish` closes it from inside (when choosing something, for example)
     * @param {() => void} [options.accept]
     * @param {string | null} [options.doneLabel] The accept button; `null`, without it (it closes on choosing)
     * @param {string} [options.cancelLabel]
     * @returns {Promise<boolean>} Whether it was accepted
     */
    static dialog({ document, title, body, accept = () => {}, doneLabel = 'Hecho', cancelLabel = 'Cancelar' }) {
        /** @param {string} tag @param {Record<string, string>} attributes @param {string} [text] */
        const make = (tag, attributes, text) => {
            const element = document.createElement(tag);
            for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
            if (text !== undefined) element.textContent = text;
            return element;
        };
        // The attributes and not the properties: the component may not have been loaded yet
        const dialog = make('wa-dialog', { class: 'campos-orden-dialogo', ...(title ? { label: title } : { 'without-header': '' }) });
        const done = doneLabel === null ? null : make('wa-button', { slot: 'footer', variant: 'brand' }, doneLabel);
        const cancel = make('wa-button', { slot: 'footer', appearance: 'plain' }, cancelLabel);

        return new Promise(resolve => {
            let finished = false;
            let release = () => {};   // uses up the history step that Back closes (BackClose)
            const finish = (/** @type {boolean} */ accepted) => {
                if (finished) return;
                finished = true;
                release();
                if (accepted) accept();
                resolve(accepted);
                /** @type {any} */ (dialog).open = false;
            };
            // The events of whatever is inside (a color picker, another window) also bubble up to here
            dialog.addEventListener('wa-hide', event => { if (event.target === dialog) finish(false); });
            dialog.addEventListener('wa-after-hide', event => { if (event.target === dialog) dialog.remove(); });
            dialog.append(...body(finish), ...(done ? [done] : []), cancel);
            done?.addEventListener('click', () => finish(true));
            cancel.addEventListener('click', () => finish(false));
            document.body.append(dialog);
            dialog.setAttribute('open', '');
            release = BackClose.push(() => finish(false));
        });
    }

    /**
     * A box that filters what it offers as you type, with the preferred ones first: arrows to move, Enter to choose the marked one (or the
     * first) and the mouse too. It does not submit the form that may be behind it.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {() => {value: string, label: string}[]} options.choices What can be chosen now (asked each time it is painted)
     * @param {(value: string) => void} options.onPick
     * @param {() => string[]} [options.preferred] The ones that go first
     * @param {string} [options.placeholder]
     * @param {string} [options.preferredLabel] The heading of the preferred ones
     * @param {string} [options.emptyText] What it says if there is nothing left to offer
     * @returns {{box: HTMLInputElement, options: HTMLElement, refresh: () => void}}
     */
    static combo({ document, choices, onPick, preferred = () => [], placeholder = 'Buscar...', preferredLabel = '', emptyText = 'No quedan más.' }) {
        const make = (/** @type {string} */ tag, /** @type {Record<string, any>} */ props, /** @type {(Node | string)[]} */ children) => Floating.#make(document, tag, props, children);
        const box = Elements.input(document, { type: 'search', className: 'campos-combo-entrada', placeholder });
        box.setAttribute('autocomplete', 'off');
        box.setAttribute('role', 'combobox');
        box.setAttribute('aria-expanded', 'true');
        const options = make('ul', { className: 'campos-combo-lista' });
        options.setAttribute('role', 'listbox');
        /** @type {string[]} What is seen in the list now, in order: what the arrows move over */
        let shown = [];
        let active = 0;

        const refresh = () => {
            const { preferred: first, others } = Floating.searchChoices(choices(), preferred(), box.value);
            shown = [...first, ...others].map(c => c.value);
            active = Math.min(active, Math.max(0, shown.length - 1));
            const item = (/** @type {{value: string, label: string}} */ c) => {
                const li = make('li', { textContent: c.label, className: shown[active] === c.value ? 'activa' : '' });
                li.setAttribute('role', 'option');
                // mousedown and not click: so the box does not lose focus and several can be chosen in a row
                li.addEventListener('mousedown', (/** @type {Event} */ event) => { event.preventDefault(); take(c.value); });
                return li;
            };
            const heading = (/** @type {string} */ text) => make('li', { className: 'grupo', textContent: text });
            options.replaceChildren(...(shown.length
                ? [...(first.length && preferredLabel ? [heading(preferredLabel)] : []), ...first.map(item),
                    ...(first.length && others.length ? [heading('Las demás')] : []), ...others.map(item)]
                : [make('li', { className: 'calendario-nota', textContent: box.value.trim() ? 'Ninguna encaja.' : emptyText })]));
            options.querySelector('.activa')?.scrollIntoView?.({ block: 'nearest' });
        };
        const take = (/** @type {string} */ value) => {
            box.value = '';
            active = 0;
            onPick(value);
            refresh();
            box.focus();
        };
        box.addEventListener('input', () => { active = 0; refresh(); });
        box.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                active = Math.max(0, Math.min(shown.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)));
                refresh();
            } else if (event.key === 'Enter') {
                event.preventDefault();   // so it does not submit the form behind
                if (shown.length) take(shown[active]);
            }
        });
        refresh();
        return { box, options, refresh };
    }
}
