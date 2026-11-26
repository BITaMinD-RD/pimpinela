// @ts-check

/**
 * Saber si una tecla se esta escribiendo en una caja de texto, para que los atajos de la pagina (Ctrl+Z) no se lleven lo que es de la caja. Las cajas de Web Awesome
 * (`wa-input`, `wa-textarea`) llevan dentro la de verdad, y desde fuera el evento parece salir del propio componente, que no es una caja.
 *
 *   document.addEventListener('keydown', event => { if (Typing.isTyping(event)) return; ... });
 */
export class Typing {
  /** Donde se escribe: las cajas del navegador, que son tambien las que llevan dentro las de Web Awesome */
  static SELECTOR = 'input, textarea, select, [contenteditable]';

  /**
   * Si un evento del teclado sale de donde se escribe. Fuera de un `wa-input` el evento parece salir del propio componente, que no es una caja: la de verdad
   * esta dentro, y es la primera de su camino.
   *
   * @param {Event} event
   * @returns {boolean}
   */
  static isTyping(event) {
    const origin = /** @type {any} */ (event.composedPath?.()[0] ?? event.target);
    return Boolean(origin?.closest?.(Typing.SELECTOR));
  }
}
