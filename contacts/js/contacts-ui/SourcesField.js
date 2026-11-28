// The sources of an entry (the providers that speak about it) as a form field: a summary with a button that opens a floating
// window where they are removed, reordered (the first one is where its name comes from) and added. It imports `Floating` and `Sources`.

import { Sources } from 'pimpinela-core/Sources.js';
import { Elements } from './Elements.js';
import { Floating } from './Floating.js';

export class SourcesField {
    /** What providers that belong to nobody in particular are called */
    static NAMES = { osm: 'OSM', survey: 'Survey (nosotros)' };

    /**
     * How a source looks: the provider, its id and the name it gives.
     *
     * @param {Sources.Source} source
     * @returns {string}
     */
    static label(source) {
        return `${SourcesField.NAMES[source.provider] ?? source.provider}${source.ref !== undefined ? ` ${source.ref}` : ''}${source.name ? ` · ${source.name}` : ''}`;
    }

    /**
     * @param {object} options
     * @param {Document} options.document
     * @param {Sources.Source[]} options.sources The current ones; they are not touched, the field works with a copy
     * @param {string[]} [options.known] Providers offered when typing, besides the usual ones
     * @param {string} [options.id] So that two fields on the same page do not share the list of providers
     * @returns {HTMLElement & {sources: Sources.Source[]}} What was chosen is the element's `sources`
     */
    static make({ document, sources, known = [], id = '' }) {
        const make = (/** @type {string} */ tag, /** @type {Record<string, any>} */ props, /** @type {(Node | string)[]} */ children = []) => {
            const element = document.createElement(tag);
            Object.assign(element, props);
            element.append(...children);
            return element;
        };
        const list = sources.map(s => ({ ...s }));
        const summary = make('span', { className: 'campos-orden-resumen' });
        const edit = Elements.button(document, { text: 'Editar fuentes...' });
        const widget = Object.assign(make('div', { className: 'campos-orden-widget' }, [summary, edit]), { sources: list });

        const paintSummary = () => {
            summary.textContent = list.length ? list.map(SourcesField.label).join(' · ') : 'Sin fuentes: lo apuntas tú';
        };
        edit.addEventListener('click', async () => {
            if (await SourcesField.#edit(document, list, [...new Set([...Object.keys(SourcesField.NAMES), ...known])], id, make)) {
                paintSummary();
                widget.dispatchEvent(new (document.defaultView?.Event ?? Event)('change', { bubbles: true }));   // tells that it has changed, for Save
            }
        });
        paintSummary();
        return widget;
    }

    /**
     * The floating window: the list (up, down, remove) and, below, a row to add one (provider, id and name). Removing a source
     * detaches the entry from what that provider says about it: what it brings later will be another entry. Changes only apply with «Hecho».
     *
     * @param {Document} document
     * @param {Sources.Source[]} list Changed on accepting
     * @param {string[]} known
     * @param {string} id
     * @param {(tag: string, props: Record<string, any>, children?: (Node | string)[]) => any} make
     * @returns {Promise<boolean>} Whether it was accepted
     */
    static #edit(document, list, known, id, make) {
        const draft = list.map(s => ({ ...s }));
        const ol = make('ol', { className: 'campos-orden' });
        const providers = make('datalist', { id: `fuentes-conocidas-${id}` }, known.map(p => make('option', { value: p }, [])));
        const provider = make('input', { className: 'input', placeholder: 'proveedor' });
        provider.setAttribute('list', providers.id);
        const ref = Elements.input(document, { placeholder: 'id en el proveedor' });
        const name = Elements.input(document, { placeholder: 'nombre que le da' });
        const note = make('p', { className: 'calendario-nota' });
        const add = Elements.button(document, { text: 'Añadir' });
        const paint = Floating.paintList({ document, ol, items: draft, labelOf: SourcesField.label, empty: 'Sin fuentes: lo apuntas tú' });

        const take = () => {
            const key = provider.value.trim().toLowerCase();
            if (!/^[a-z][a-z0-9_-]*$/.test(key)) { note.textContent = `«${provider.value}» no es un proveedor: letras minusculas, numeros, - y _.`; return; }
            if (draft.some(s => s.provider === key && s.ref === (ref.value.trim() || undefined))) { note.textContent = 'Esa fuente ya está.'; return; }
            draft.push(Sources.clean({ provider: key, ref: ref.value.trim() || undefined, name: name.value.trim() || undefined }));
            provider.value = ref.value = name.value = '';
            note.textContent = '';
            paint();
            provider.focus();
        };
        add.addEventListener('click', take);
        for (const input of [provider, ref, name]) {
            input.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => { if (event.key === 'Enter') { event.preventDefault(); take(); } });
        }
        paint();
        return Floating.dialog({ document, title: 'Fuentes', body: () => [ol, make('div', { className: 'campos-fila' }, [provider, ref, name, add]), providers, note],
            accept: () => list.splice(0, list.length, ...draft) });
    }
}
