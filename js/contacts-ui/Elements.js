// @ts-check

import { ButtonLabel } from '../forms/ButtonLabel.js';

/**
 * Los elementos de Web Awesome que estas pantallas crean desde el codigo: un boton (`wa-button`), una caja (`wa-input`, `wa-textarea`) y un interruptor
 * (`wa-switch`), con lo poco que se usa aqui. Se usan los atributos y no las propiedades porque el componente puede no haberse cargado todavia; despues se leen y
 * se escriben con `value` (o `checked`) y avisan con `input` y `change`, como las cajas del navegador.
 *
 *   const guardar = Elements.button(document, { text: 'Guardar', type: 'submit', primary: true });
 *   const nombre = Elements.input(document, { label: 'Nombre', placeholder: 'Como lo llamas' });
 */
export class Elements {
  /**
   * Un `<wax-combobox>` (lib/webawesome-extras: la pagina importa `WaxCombobox.js`): un cuadro donde se elige de una lista con un buscador.
   *
   * @param {Document} document
   * @param {{choices?: {value: string, label: string}[], value?: string, placeholder?: string, emptyLabel?: string, emptyText?: string, name?: string, required?: boolean}} [properties] Se ponen
   *   en este orden: las opciones antes que el valor
   * @returns {HTMLElement & {value: string, choices: {value: string, label: string}[]}}
   */
  static combobox(document, properties = {}) {
    return /** @type {any} */ (Object.assign(document.createElement('wax-combobox'), properties));
  }

  /**
   * @param {Document} document
   * @param {object} [options]
   * @param {string} [options.text] Lo que dice
   * @param {'button' | 'submit'} [options.type] `submit` envia el formulario que lo contiene
   * @param {string} [options.title] Lo que dice al dejar el raton encima
   * @param {string} [options.label] Su nombre para quien no ve lo que dibuja (un aspa, una flecha); `ButtonLabel` se lo pasa al boton de dentro
   * @param {boolean} [options.primary] El principal de la pantalla: relleno con el acento (`variant="brand"`); los demas, solo el borde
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
   * @param {string} [options.type] `text`, `number`, `search`, `password`...; `textarea` es una caja de varias lineas
   * @param {string | number} [options.value]
   * @param {string} [options.placeholder]
   * @param {string} [options.label] Encima de la caja
   * @param {string} [options.inputmode] El teclado del movil: `numeric`...
   * @param {number} [options.rows] Las lineas de un `textarea`
   * @param {string} [options.className]
   * @returns {HTMLElement}
   */
  static input(document, { type = 'text', value = '', placeholder = '', label = '', inputmode, rows, className } = {}) {
    const textarea = type === 'textarea';
    const box = document.createElement(textarea ? 'wa-textarea' : 'wa-input');
    if (!textarea) box.setAttribute('type', type);
    // El valor, como atributo y como propiedad: si el componente aun no esta cargado, `value` se lee igual. Y nunca sin valor: una caja vacia de Web Awesome
    // da `null` y no `''`, como la daria una caja del navegador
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
   * @param {string} text Lo que dice, al lado
   * @returns {HTMLElement} Un `wa-switch` apagado; se lee y se escribe con `checked`
   */
  static toggle(document, text) {
    const toggle = document.createElement('wa-switch');
    toggle.textContent = text;
    /** @type {any} */ (toggle).checked = false;
    return toggle;
  }
}
