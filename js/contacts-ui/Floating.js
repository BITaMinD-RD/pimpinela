// Lo que comparten las ventanas flotantes de los editores (sedes, fuentes, fundir): la ventana con «Hecho» y «Cancelar», y un cuadro que filtra lo
// que se ofrece segun se escribe. Importa `TextSearch` (la busqueda tolerante de la aplicacion) y `BackClose` (lib/controls-ui), y necesita Web Awesome cargado (lib/webawesome, el `wa-dialog`). Se dibuja con el `document` que le den.

import { TextSearch } from '../text/TextSearch.js';
import { BackClose } from '../controls-ui/BackClose.js';
import { Button } from '../controls-ui/Button.js';
import { Input } from '../controls-ui/Input.js';
import { ComboBox } from '../controls-ui/ComboBox.js';

export class Floating {
    /**
     * @param {{value: string, label: string}[]} choices
     * @param {string[]} [preferredIds] Las que van primero, en este orden (las del club, para un equipo)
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
     * Lo que se ofrece al escribir: las que encajan con lo escrito (sin mayusculas ni acentos y perdonando faltas, como `TextSearch`),
     * las preferidas primero y despues las demas. Sin nada escrito, todas.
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
     * Pinta una lista ordenada en `ol`: la primera, con una estrella, cada una con sus botones para subirla, bajarla y quitarla. Cada cambio
     * se hace sobre `items` y vuelve a pintar.
     *
     * @template T
     * @param {object} options
     * @param {Document} options.document
     * @param {HTMLElement} options.ol
     * @param {T[]} options.items
     * @param {(item: T) => string} options.labelOf
     * @param {string} options.empty Lo que dice si no hay ninguna
     * @param {() => void} [options.after] Lo que hay que repintar ademas
     * @returns {() => void} Quien la repinta
     */
    static paintList({ document, ol, items, labelOf, empty, after = () => {} }) {
        const make = (/** @type {string} */ tag, /** @type {Record<string, any>} */ props, /** @type {(Node | string)[]} */ children) => Floating.#make(document, tag, props, children);
        const paint = () => {
            const button = (/** @type {string} */ text, /** @type {string} */ title, /** @type {() => void} */ action) => {
                const b = Button.make(document, { text, title, label: title });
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
     * La ventana de «Borrar»: si algo enlaza la entrada (`blocking`), lo dice, que se puede fundir con otro, y solo deja cerrar; si no, pide
     * confirmacion, y dice lo que se va con ella (`carried`).
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.name Como se llama lo que se borra
     * @param {{count: number, one: string, many: string}[]} options.blocking Lo que lo enlaza; vacio, se puede borrar
     * @param {{count: number, one: string, many: string}[]} [options.carried] Lo que se borra con ella
     * @param {boolean} [options.canMerge] Si se puede fundir con otro (se dice al avisar de lo que lo enlaza)
     * @returns {Promise<boolean>} Si se confirmo el borrado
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
     * La ventana de confirmacion de cualquier borrado o cambio que no se puede deshacer: la pregunta y «Aceptar» / «Cancelar». Es la misma
     * ventana que `confirmRemove` (que la usa), para que todo se confirme igual.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.question Lo que se va a hacer y, si no se puede deshacer, que no se puede
     * @param {string} [options.title] Vacio, sin titulo
     * @param {string} [options.doneLabel]
     * @param {string} [options.cancelLabel]
     * @returns {Promise<boolean>} Si se confirmo
     */
    static confirm({ document, question, title = '', doneLabel = 'Aceptar', cancelLabel = 'Cancelar' }) {
        return Floating.dialog({
            document, title, doneLabel, cancelLabel,
            body: () => [Floating.#make(document, 'p', { textContent: question })]
        });
    }

    /**
     * Añadir algo a una relacion: elegir uno de los que hay o, si no esta, crearlo con lo que se ha escrito.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.title
     * @param {{value: string, label: string}[]} options.choices
     * @param {{label: string, create: (name: string) => Promise<string>}[]} [options.creators] Un boton por cada cosa nueva que se puede crear; cada uno crea con ese nombre y da su id
     * @param {Node[]} [options.extra] Lo que se pide ademas, como un rol
     * @param {string} [options.placeholder]
     * @returns {Promise<string | null>} El elegido o el creado; `null`, nada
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
                    const button = Button.make(document, { text: label });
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
     * Unas pocas preguntas en una ventana: cada una se elige de una lista, y se puede dejar sin elegir.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.title
     * @param {{key: string, label: string, choices: {value: string, label: string}[]}[]} options.fields
     * @returns {Promise<Record<string, string> | null>} Lo elegido, por `key`; `null`, cancelado
     */
    static async ask({ document, title, fields }) {
        const boxes = fields.map(field => ({ ...field, box: new ComboBox({ document, choices: field.choices, value: '', emptyLabel: '(ninguno)', emptyText: 'Ningún resultado.' }).element }));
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
     * Una ventana flotante (un `wa-dialog` de Web Awesome, lib/webawesome) con su titulo, lo que lleva dentro y los botones de aceptar y cancelar. Solo aceptar llama a
     * `accept`, que es quien aplica los cambios. Cada boton termina por si mismo; Esc, pulsar fuera y Atras (BackClose) cancelan.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.title Vacio, sin titulo
     * @param {(finish: (accepted: boolean) => void) => Node[]} options.body Lo que lleva dentro; `finish` la cierra desde dentro (al elegir algo, por ejemplo)
     * @param {() => void} [options.accept]
     * @param {string | null} [options.doneLabel] El boton de aceptar; `null`, sin el (se cierra al elegir)
     * @param {string} [options.cancelLabel]
     * @returns {Promise<boolean>} Si se acepto
     */
    static dialog({ document, title, body, accept = () => {}, doneLabel = 'Hecho', cancelLabel = 'Cancelar' }) {
        /** @param {string} tag @param {Record<string, string>} attributes @param {string} [text] */
        const make = (tag, attributes, text) => {
            const element = document.createElement(tag);
            for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
            if (text !== undefined) element.textContent = text;
            return element;
        };
        // Los atributos y no las propiedades: el componente puede no haberse cargado todavia
        const dialog = make('wa-dialog', { class: 'campos-orden-dialogo', ...(title ? { label: title } : { 'without-header': '' }) });
        const done = doneLabel === null ? null : make('wa-button', { slot: 'footer', variant: 'brand' }, doneLabel);
        const cancel = make('wa-button', { slot: 'footer', appearance: 'plain' }, cancelLabel);

        return new Promise(resolve => {
            let finished = false;
            let release = () => {};   // gasta el paso del historial que Atras cierra (BackClose)
            const finish = (/** @type {boolean} */ accepted) => {
                if (finished) return;
                finished = true;
                release();
                if (accepted) accept();
                resolve(accepted);
                /** @type {any} */ (dialog).open = false;
            };
            // Los eventos de lo que haya dentro (un selector de color, otra ventana) tambien suben hasta aqui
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
     * Un cuadro que filtra lo que ofrece segun se escribe, con las preferidas primero: flechas para moverse, Enter para elegir la marcada (o la
     * primera) y el raton tambien. No envia el formulario que pueda haber detras.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {() => {value: string, label: string}[]} options.choices Lo que se puede elegir ahora (se pregunta cada vez que se pinta)
     * @param {(value: string) => void} options.onPick
     * @param {() => string[]} [options.preferred] Las que van primero
     * @param {string} [options.placeholder]
     * @param {string} [options.preferredLabel] El encabezado de las preferidas
     * @param {string} [options.emptyText] Lo que dice si no queda nada que ofrecer
     * @returns {{box: HTMLInputElement, options: HTMLElement, refresh: () => void}}
     */
    static combo({ document, choices, onPick, preferred = () => [], placeholder = 'Buscar...', preferredLabel = '', emptyText = 'No quedan más.' }) {
        const make = (/** @type {string} */ tag, /** @type {Record<string, any>} */ props, /** @type {(Node | string)[]} */ children) => Floating.#make(document, tag, props, children);
        const box = Input.make(document, { type: 'search', className: 'campos-combo-entrada', placeholder });
        box.setAttribute('autocomplete', 'off');
        box.setAttribute('role', 'combobox');
        box.setAttribute('aria-expanded', 'true');
        const options = make('ul', { className: 'campos-combo-lista' });
        options.setAttribute('role', 'listbox');
        /** @type {string[]} Lo que se ve en la lista ahora, en orden: sobre lo que se mueven las flechas */
        let shown = [];
        let active = 0;

        const refresh = () => {
            const { preferred: first, others } = Floating.searchChoices(choices(), preferred(), box.value);
            shown = [...first, ...others].map(c => c.value);
            active = Math.min(active, Math.max(0, shown.length - 1));
            const item = (/** @type {{value: string, label: string}} */ c) => {
                const li = make('li', { textContent: c.label, className: shown[active] === c.value ? 'activa' : '' });
                li.setAttribute('role', 'option');
                // mousedown y no click: asi el cuadro no pierde el foco y se pueden ir eligiendo varias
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
                event.preventDefault();   // que no envie el formulario de detras
                if (shown.length) take(shown[active]);
            }
        });
        refresh();
        return { box, options, refresh };
    }
}
