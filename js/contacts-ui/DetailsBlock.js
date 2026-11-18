// El nombre, las señas y las notas de una entrada, con dos vistas: la de mostrar, con todo lo que se sabe, y la de editar, que abre un boton. Es lo mismo en una persona, una organizacion, un equipo o una sede: los campos estan aqui una vez (`FIELDS`), sin variantes, y lo que tenga de mas cada pantalla se
// añade detras. `MasterEditorView` los agrupa solos: basta con que un campo lleve `details`.

import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Button } from '../controls-ui/Button.js';

export class DetailsBlock {
    /** Los campos: las claves con punto van dentro de otro objeto de los valores (`address`), como los entiende `PartyEditor`. Las señas se heredan:
     * un equipo sin las suyas enseña las de su club (`MasterEditorView.underOf`) */
    static FIELDS = [
        { key: 'name', label: 'Nombre', row: 'nombre' },
        { key: 'familyName', label: 'Apellido', row: 'nombre', narrow: true },
        { key: 'telephone', label: 'Teléfonos', type: 'values', inherits: true },
        { key: 'email', label: 'Correos', type: 'values', inherits: true },
        { key: 'url', label: 'Webs', type: 'values', inherits: true },
        { key: 'image', label: 'Imagen', inherits: true },
        { key: 'color', label: 'Color', type: 'color', inherits: true, swatches: OrganizationsEntry.PALETTE, valueFrom: (/** @type {any} */ e) => e?.color?.[0],
            display: (/** @type {string | undefined} */ color) => (color ? Object.assign(globalThis.document.createElement('span'), { className: 'campos-muestra', style: `background: ${color}`, title: color }) : undefined) },
        ...[['streetAddress', 'Dirección'], ['addressLocality', 'Población', 'sitio'], ['postalCode', 'C. postal', 'sitio', true],
            ['addressRegion', 'Provincia', 'zona'], ['addressCountry', 'País', 'zona', true]]
            .map(([part, label, row, narrow]) => ({ key: `address.${part}`, label, row, narrow, inherits: true, valueFrom: (/** @type {any} */ e) => e?.address?.[part] })),
        { key: 'lat', label: 'Latitud', row: 'punto', inherits: true },
        { key: 'lon', label: 'Longitud', row: 'punto', inherits: true },
        { key: 'additionalProperty', label: 'Otros datos', type: 'values', typeLabel: 'Campo', valueFrom: (/** @type {any} */ e) => e?.additionalProperty?.filter((/** @type {any} */ item) => !OrganizationsEntry.isExtension(item)) },
        { key: 'notes', label: 'Notas', type: 'textarea' }
    ].map(field => ({ ...field, details: true }));

    /**
     * @param {{key: string, label: string, value: any}[]} items Cada campo, con lo que dice
     * @returns {{key: string, label: string, value: any}[]} Lo que se sabe, que es lo que se ensena
     */
    static known(items) {
        return items.filter(({ value }) => DetailsBlock.said(value));
    }

    /** @param {any} value @returns {boolean} Si dice algo: ni nada, ni vacio, ni una lista vacia */
    static said(value) {
        return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && !value.length);
    }

    /**
     * @param {Document} document
     * @param {{key: string, value: any}} item
     * @returns {HTMLElement} Como se ve un dato: la web es un enlace y la imagen, una imagen. Un campo puede dar ya el elemento (`display`)
     */
    static #value(document, { key, value }) {
        if (value?.nodeType) return value;
        if (Array.isArray(value) && typeof value[0] === 'object') {
            const list = document.createElement('div');
            // Las etiquetas de los datos libres salen como burbujas, detras de los demas
            const keywords = key === 'additionalProperty' ? OrganizationsEntry.keywordsOf({ additionalProperty: value }) : [];
            for (const { value: text, type } of value.filter((/** @type {any} */ item) => !keywords.length || item.type !== 'keywords')) {
                const line = document.createElement('div');
                const href = key === 'telephone' ? `tel:${text.replace(/\s/g, '')}` : key === 'email' ? `mailto:${text}` : /^https?:/i.test(text) ? text : '';
                line.append(...(type ? [`${type}: `] : []), href ? Object.assign(document.createElement('a'), { href, textContent: text }) : text);
                list.append(line);
            }
            if (keywords.length) {
                const bubbles = document.createElement('div');
                bubbles.className = 'campos-etiquetas';
                bubbles.append(...keywords.map(text => Object.assign(document.createElement('span'), { className: 'campos-etiqueta', textContent: text })));
                list.append(bubbles);
            }
            return list;
        }
        const safe = /^https?:/i.test(String(value));
        if (key === 'url' && safe) return Object.assign(document.createElement('a'), { href: value, textContent: value, target: '_blank', rel: 'noopener' });
        if (key === 'image' && safe) return Object.assign(document.createElement('img'), { src: value, alt: '', className: 'campos-senas-imagen' });
        return Object.assign(document.createElement('dd'), { textContent: value });
    }

    /**
     * @param {Document} document
     * @param {Node[]} main
     * @param {Node[]} aside
     * @returns {HTMLElement} Dos columnas, o una si no hay nada al lado o no caben
     */
    static #columns(document, main, aside) {
        const columns = document.createElement('div');
        columns.className = 'campos-columnas';
        for (const nodes of [main, aside].filter(group => group.length)) {
            const column = document.createElement('div');
            column.append(...nodes);
            columns.append(column);
        }
        return columns;
    }

    /**
     * Dos vistas de lo mismo. La de mostrar: el nombre, sus datos si los tiene y Editar. La de editar: los campos, Guardar y Cancelar.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.title El nombre
     * @param {Node[]} options.rows Los campos
     * @param {{key: string, label: string, value: any, inherited?: string}[]} options.items Lo que dice cada campo, sin el nombre; `inherited`: de quien lo hereda, vacio si es lo de su clase
     * @param {Node[]} [options.aside] Lo que va en una columna a la derecha de los datos, en la de mostrar
     * @param {Node[]} [options.editAside] Y en la de editar, a la derecha de los campos
     * @param {HTMLElement} options.save El boton de guardar, que es del formulario de fuera
     * @param {() => void} options.onCancel Volver sin guardar
     * @param {boolean} options.open En la de editar desde el principio, como una entrada nueva
     * @returns {HTMLElement}
     */
    static make({ document, title, rows, items, aside = [], editAside = [], save, onCancel, open }) {
        const element = document.createElement('div');
        element.className = 'campos-senas';

        const cancel = Button.make(document, { text: 'Cancelar' });
        cancel.addEventListener('click', onCancel);
        const buttons = document.createElement('div');
        buttons.className = 'campos-fila';
        buttons.append(save, cancel);
        const editing = document.createElement('div');
        editing.append(DetailsBlock.#columns(document, rows, editAside), buttons);
        editing.hidden = !open;

        const list = document.createElement('dl');
        list.className = 'campos-senas-datos';
        for (const item of DetailsBlock.known(items)) {
            const value = DetailsBlock.#value(document, item);
            const cell = document.createElement('dd');
            if (value.localName === 'dd') cell.textContent = value.textContent; else cell.append(value);
            // Lo que no es suyo, en gris y diciendo de quien es; lo de su clase, solo en gris
            if (item.inherited !== undefined) { cell.classList.add('campos-heredado'); if (item.inherited) cell.append(` de ${item.inherited}`); }
            list.append(Object.assign(document.createElement('dt'), { textContent: item.label }), cell);
        }
        const edit = Button.make(document, { text: 'Editar' });
        const header = document.createElement('div');
        header.className = 'campos-seccion';
        header.append(Object.assign(document.createElement('h3'), { className: 'campos-senas-nombre', textContent: title }), edit);
        const showing = document.createElement('div');
        showing.className = 'campos-senas-vista';
        showing.hidden = open;
        showing.append(header, DetailsBlock.#columns(document, [list], aside));
        edit.addEventListener('click', () => { showing.hidden = true; editing.hidden = false; });

        element.append(showing, editing);
        return element;
    }
}
