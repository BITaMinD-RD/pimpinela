// @ts-check

/**
 * El nombre de un `wa-button` que solo dibuja un icono (un aspa, una flecha). `aria-label` puesto en el `wa-button` no llega al boton de dentro, que es el que leen los
 * lectores de pantalla: esto se lo pasa cuando el componente esta listo.
 *
 *   boton.setAttribute('aria-label', 'Quitar');
 *   ButtonLabel.forward(boton);
 */
export class ButtonLabel {
  /**
   * @param {Element} button Un `wa-button` con `aria-label`; sin el, no hace nada
   */
  static forward(button) {
    const label = button.getAttribute('aria-label');
    if (!label) return;
    const ready = /** @type {any} */ (button).updateComplete ?? globalThis.customElements?.whenDefined('wa-button').then(() => /** @type {any} */ (button).updateComplete);
    Promise.resolve(ready).then(() => button.shadowRoot?.querySelector('[part~="base"]')?.setAttribute('aria-label', label));
  }

  /**
   * Los `wa-button` que ya estan en la pagina y llevan `aria-label`.
   *
   * @param {ParentNode} [root]
   */
  static forwardAll(root = globalThis.document) {
    root.querySelectorAll('wa-button[aria-label]').forEach(button => ButtonLabel.forward(button));
  }
}
