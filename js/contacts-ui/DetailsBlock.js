// The name, the contact details and the notes of an entry, with two views: the display one, with everything that is known, and the edit one, which a button opens. It is the same for a person, an organization, a team or a site: the fields are here once (`FIELDS`), without variants, and whatever more each screen has is
// added after them. `MasterEditorView` groups them on its own: it is enough for a field to carry `details`.

import { OrganizationsEntry } from '../contacts/OrganizationsEntry.js';
import { Elements } from './Elements.js';

export class DetailsBlock {
    /** The fields: dotted keys go inside another object of the values (`address`), as `PartyEditor` understands them. The contact details are inherited:
     * a team without its own shows those of its club (`MasterEditorView.underOf`) */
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
     * @param {{key: string, label: string, value: any}[]} items Each field, with what it says
     * @returns {{key: string, label: string, value: any}[]} What is known, which is what is shown
     */
    static known(items) {
        return items.filter(({ value }) => DetailsBlock.said(value));
    }

    /** @param {any} value @returns {boolean} Whether it says anything: neither nothing, nor empty, nor an empty list */
    static said(value) {
        return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && !value.length);
    }

    /**
     * @param {Document} document
     * @param {{key: string, value: any}} item
     * @returns {HTMLElement} How a datum looks: the website is a link and the image, an image. A field can already give the element (`display`)
     */
    static #value(document, { key, value }) {
        if (value?.nodeType) return value;
        if (Array.isArray(value) && typeof value[0] === 'object') {
            const list = document.createElement('div');
            // The tags of the free-form data come out as bubbles, after the others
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
     * @returns {HTMLElement} Two columns, or one if there is nothing beside it or they do not fit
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
     * Two views of the same thing. The display one: the name, its data if it has any and Edit. The edit one: the fields, Save and Cancel.
     *
     * @param {object} options
     * @param {Document} options.document
     * @param {string} options.title The name
     * @param {Node[]} options.rows The fields
     * @param {{key: string, label: string, value: any, inherited?: string}[]} options.items What each field says, without the name; `inherited`: whom it is inherited from, empty if it is that of its kind
     * @param {Node[]} [options.aside] What goes in a column to the right of the data, in the display view
     * @param {Node[]} [options.editAside] And in the edit view, to the right of the fields
     * @param {HTMLElement} options.save The save button, which belongs to the outer form
     * @param {() => void} options.onCancel Go back without saving
     * @param {boolean} options.open In the edit view from the start, like a new entry
     * @returns {HTMLElement}
     */
    static make({ document, title, rows, items, aside = [], editAside = [], save, onCancel, open }) {
        const element = document.createElement('div');
        element.className = 'campos-senas';

        const cancel = Elements.button(document, { text: 'Cancelar' });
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
            // What is not its own, in grey and saying whose it is; what is of its kind, only in grey
            if (item.inherited !== undefined) { cell.classList.add('campos-heredado'); if (item.inherited) cell.append(` de ${item.inherited}`); }
            list.append(Object.assign(document.createElement('dt'), { textContent: item.label }), cell);
        }
        const edit = Elements.button(document, { text: 'Editar' });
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
