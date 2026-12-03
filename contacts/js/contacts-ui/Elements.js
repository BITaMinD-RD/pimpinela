// @ts-check

import { ButtonLabel } from 'pimpinela-contacts/forms/ButtonLabel.js';

/**
 * The Web Awesome elements that these screens create from code: a button (`wa-button`), a box (`wa-input`, `wa-textarea`) and a switch
 * (`wa-switch`), with the little that is used here. Attributes are used and not properties because the component may not have been loaded yet; afterwards they are read and
 * written with `value` (or `checked`) and notify with `input` and `change`, like the browser's boxes.
 *
 *   const save = Elements.button(document, { text: 'Save', type: 'submit', primary: true });
 *   const name = Elements.input(document, { label: 'Name', placeholder: 'What you call it' });
 */
export class Elements {
  /**
   * A `<wax-combobox>` (lib/webawesome-extras: the page loads the elements): a box where you choose from a list with a search field.
   *
   * @param {Document} document
   * @param {{choices?: {value: string, label: string}[], value?: string, placeholder?: string, emptyLabel?: string, emptyText?: string, name?: string, required?: boolean}} [properties] They are set
   *   in this order: the options before the value
   * @returns {HTMLElement & {value: string, choices: {value: string, label: string}[]}}
   */
  static combobox(document, properties = {}) {
    return /** @type {any} */ (Object.assign(document.createElement('wax-combobox'), properties));
  }

  /**
   * @param {Document} document
   * @param {object} [options]
   * @param {string} [options.text] What it says
   * @param {'button' | 'submit'} [options.type] `submit` submits the form that contains it
   * @param {string} [options.title] What it says when the mouse rests on it
   * @param {string} [options.label] Its name for whoever cannot see what it draws (a cross, an arrow); `ButtonLabel` passes it to the button inside
   * @param {boolean} [options.primary] The main one of the screen: filled with the accent (`variant="brand"`); the others, only the border
   * @returns {HTMLElement}
   */
  static button(document, { text = '', type = 'button', title, label, primary = false } = {}) {
    const button = document.createElement('wa-button');
    button.setAttribute('type', type);
    button.textContent = text;
    if (title) button.setAttribute('title', title);
    if (primary) button.setAttribute('variant', 'brand');
    else button.setAttribute('appearance', 'outlined');
    if (label) {
      button.setAttribute('aria-label', label);
      ButtonLabel.forward(button);
    }
    return button;
  }

  /**
   * @param {Document} document
   * @param {object} [options]
   * @param {string} [options.type] `text`, `number`, `search`, `password`...; `textarea` is a multi-line box
   * @param {string | number} [options.value]
   * @param {string} [options.placeholder]
   * @param {string} [options.label] Above the box
   * @param {string} [options.inputmode] The mobile keyboard: `numeric`...
   * @param {number} [options.rows] The lines of a `textarea`
   * @param {string} [options.className]
   * @returns {HTMLElement}
   */
  static input(document, { type = 'text', value = '', placeholder = '', label = '', inputmode, rows, className } = {}) {
    const textarea = type === 'textarea';
    const box = document.createElement(textarea ? 'wa-textarea' : 'wa-input');
    if (!textarea) box.setAttribute('type', type);
    // The value, as attribute and as property: if the component is not loaded yet, `value` reads the same. And never without a value: an empty Web Awesome box
    // gives `null` and not `''`, as a browser box would
    box.setAttribute('value', String(value));
    /** @type {any} */ (box).value = String(value);
    if (placeholder) box.setAttribute('placeholder', placeholder);
    if (label) box.setAttribute('label', label);
    if (inputmode) box.setAttribute('inputmode', inputmode);
    if (textarea && rows) box.setAttribute('rows', String(rows));
    if (className) box.setAttribute('class', className);
    return box;
  }

  /**
   * @param {Document} document
   * @param {string} text What it says, beside it
   * @returns {HTMLElement} An unchecked `wa-switch`; it is read and written with `checked`
   */
  static toggle(document, text) {
    const toggle = document.createElement('wa-switch');
    toggle.textContent = text;
    /** @type {any} */ (toggle).checked = false;
    return toggle;
  }
}
