// Las fuentes de una entrada (los proveedores que hablan de ella) como un campo de formulario: un resumen con un boton que abre una ventana
// flotante donde se quitan, se reordenan (la primera es la de donde sale su nombre) y se añaden. Importa `Floating` y `Sources`.

import { Sources } from '../contacts/Sources.js';
import { Button } from '../controls-ui/Button.js';
import { Input } from '../controls-ui/Input.js';
import { Floating } from './Floating.js';

export class SourcesField {
    /** Como se llaman los proveedores que no son de nadie en concreto */
    static NAMES = { osm: 'OSM', survey: 'Survey (nosotros)' };

    /**
     * Como se ve una fuente: el proveedor, su id y el nombre que le da.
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
     * @param {Sources.Source[]} options.sources Las de ahora; no se tocan, el campo trabaja con una copia
     * @param {string[]} [options.known] Proveedores que se ofrecen al escribir, ademas de los de siempre
     * @param {string} [options.id] Para que dos campos de la misma pagina no compartan la lista de proveedores
     * @returns {HTMLElement & {sources: Sources.Source[]}} Lo elegido es `sources` del elemento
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
        const edit = Button.make(document, { text: 'Editar fuentes...' });
        const widget = Object.assign(make('div', { className: 'campos-orden-widget' }, [summary, edit]), { sources: list });

        const paintSummary = () => {
            summary.textContent = list.length ? list.map(SourcesField.label).join(' · ') : 'Sin fuentes: lo apuntas tú';
        };
        edit.addEventListener('click', async () => {
            if (await SourcesField.#edit(document, list, [...new Set([...Object.keys(SourcesField.NAMES), ...known])], id, make)) {
                paintSummary();
                widget.dispatchEvent(new (document.defaultView?.Event ?? Event)('change', { bubbles: true }));   // avisa de que ha cambiado, para Guardar
            }
        });
        paintSummary();
        return widget;
    }

    /**
     * La ventana flotante: la lista (subir, bajar, quitar) y, debajo, una fila para añadir una (proveedor, id y nombre). Quitar una fuente
     * desliga la entrada de lo que ese proveedor dice de ella: lo que traiga luego sera otra entrada. Los cambios solo pasan con «Hecho».
     *
     * @param {Document} document
     * @param {Sources.Source[]} list Se cambia al aceptar
     * @param {string[]} known
     * @param {string} id
     * @param {(tag: string, props: Record<string, any>, children?: (Node | string)[]) => any} make
     * @returns {Promise<boolean>} Si se acepto
     */
    static #edit(document, list, known, id, make) {
        const draft = list.map(s => ({ ...s }));
        const ol = make('ol', { className: 'campos-orden' });
        const providers = make('datalist', { id: `fuentes-conocidas-${id}` }, known.map(p => make('option', { value: p }, [])));
        const provider = make('input', { className: 'input', placeholder: 'proveedor' });
        provider.setAttribute('list', providers.id);
        const ref = Input.make(document, { placeholder: 'id en el proveedor' });
        const name = Input.make(document, { placeholder: 'nombre que le da' });
        const note = make('p', { className: 'calendario-nota' });
        const add = Button.make(document, { text: 'Añadir' });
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
