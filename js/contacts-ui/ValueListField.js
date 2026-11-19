// Una lista de valores con su tipo: los telefonos, los correos o las webs de una entrada. El primero es el principal. Se usa como un campo mas de `MasterEditorView`
// (`type: 'values'`): `list` da lo escrito y avisa con `change`. Importa `Elements`.

import { Elements } from './Elements.js';

export class ValueListField {
    /**
     * @param {object} options
     * @param {Document} options.document
     * @param {{value: string, type?: string}[]} [options.values]
     * @param {string} [options.typeLabel]
     * @returns {any} El elemento, con `list` y `ordered` como los demas campos de lista
     */
    static make({ document, values = [], typeLabel = 'Tipo' }) {
        const widget = document.createElement('div');
        widget.className = 'campos-valores';
        widget.ordered = true;
        const rows = document.createElement('div');
        const changed = () => widget.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));

        const add = (/** @type {{value?: string, type?: string}} */ item = {}) => {
            const value = Elements.input(document, { value: item.value ?? '' });
            const type = Elements.input(document, { value: item.type ?? '', placeholder: typeLabel, className: 'estrecho' });
            const remove = Elements.button(document, { text: '×', title: 'Quitar', label: 'Quitar' });
            const row = document.createElement('div');
            row.className = 'campos-fila';
            row.append(type, value, remove);
            row.read = () => ({ value: value.value, type: type.value });
            remove.addEventListener('click', () => { row.remove(); changed(); });
            rows.append(row);
        };
        for (const item of values) add(item);

        const more = Elements.button(document, { text: 'Nuevo' });
        more.addEventListener('click', () => add());
        widget.append(rows, more);
        Object.defineProperty(widget, 'list', { get: () => [...rows.children].map((/** @type {any} */ row) => row.read()) });
        return widget;
    }
}
