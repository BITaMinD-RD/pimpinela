// A list of values with their type: the phones, emails or websites of an entry. The first one is the main one. It is used as one more field of `MasterEditorView`
// (`type: 'values'`): `list` gives what was written and notifies with `change`. It imports `Elements`.

import { Elements } from './Elements.js';

export class ValueListField {
    /**
     * @param {object} options
     * @param {Document} options.document
     * @param {{value: string, type?: string}[]} [options.values]
     * @param {string} [options.typeLabel]
     * @returns {any} The element, with `list` and `ordered` like the other list fields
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
