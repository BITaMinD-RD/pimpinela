// @ts-check

/**
 * iCalendar text (RFC 5545, 3.1) as plain data and back: line folding at 75 octets, the escaping of text, parameters, and the nesting of components. It knows nothing about
 * events: a file is a list of components, each with a name, properties and sub-components, which is also how `VCALENDAR`, `VEVENT`, `VALARM` and `VTIMEZONE` look.
 *
 * Values are kept **as they are in the file** (escaped), because only whoever knows the property knows whether its value is text (`unescape` it), a list (`split` it) or a structure
 * (`RRULE`, `GEO`). Names (of components, properties and parameters) are upper case. A parameter with several values (`MEMBER="a","b"`) keeps them joined by a comma.
 *
 * Reading is lenient about the line, which it cannot lose the file for: a line with no colon is skipped, and a byte order mark, CRLF, LF or CR breaks, and a tab as the fold are accepted.
 * It is strict about the structure: a `END` that does not close the `BEGIN` it should, or a component never closed, is an error, because what is left is not worth guessing.
 *
 * @typedef {{name: string, params: Record<string, string>, value: string}} Ics.Property
 * @typedef {{name: string, properties: Ics.Property[], components: Ics.Component[]}} Ics.Component
 */
export class Ics {
  /** The length in octets at which a line is folded */
  static LINE_LIMIT = 75;

  /**
   * @param {string} text
   * @returns {string} The text of a `TEXT` value with what means something in iCalendar written as it asks (RFC 5545, 3.3.11)
   */
  static escape(text) {
    return String(text).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
  }

  /**
   * @param {string} value A `TEXT` value as it is in the file
   * @returns {string} The text: `\n` and `\N` are a line break, and a backslash before any other character is that character
   */
  static unescape(value) {
    return value.replace(/\\(.)/gs, (_, character) => (character === 'n' || character === 'N' ? '\n' : character));
  }

  /**
   * @param {string} value A list value as it is in the file (`CATEGORIES`, `EXDATE`)
   * @param {string} [separator] A single character
   * @returns {string[]} The pieces between the separators that are not escaped, still escaped; an empty value has none
   */
  static split(value, separator = ',') {
    if (value === '') return [];
    /** @type {string[]} */
    const pieces = [];
    let current = '';
    for (let i = 0; i < value.length; i++) {
      if (value[i] === '\\' && i + 1 < value.length) current += value[i] + value[++i];
      else if (value[i] === separator) {
        pieces.push(current);
        current = '';
      } else current += value[i];
    }
    pieces.push(current);
    return pieces;
  }

  /**
   * @param {string} line
   * @returns {string} The line cut in pieces of at most `LINE_LIMIT` octets, each one continuing the one before after a line break and a space (which counts); never in the middle of a character
   */
  static fold(line) {
    const encoder = new TextEncoder();
    if (encoder.encode(line).length <= Ics.LINE_LIMIT) return line;
    /** @type {string[]} */
    const parts = [];
    let current = '';
    let bytes = 0;
    for (const character of line) {
      const size = encoder.encode(character).length;
      if (bytes + size > (parts.length ? Ics.LINE_LIMIT - 1 : Ics.LINE_LIMIT)) {
        parts.push(current);
        current = '';
        bytes = 0;
      }
      current += character;
      bytes += size;
    }
    parts.push(current);
    return parts.join('\r\n ');
  }

  /**
   * @param {string} text A file
   * @returns {string[]} Its lines, with the folds undone (a break followed by a space or a tab goes, with that one character)
   */
  static unfold(text) {
    return text.replace(/^\uFEFF/, '').replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n').filter(line => line !== '');
  }

  /** @param {string} value @returns {string} A parameter value as the file writes it: RFC 6868 for the quote and the breaks, and quoted if it has `:`, `;` or `,` */
  static #paramText(value) {
    const encoded = value.replace(/\^/g, '^^').replace(/"/g, "^'").replace(/\r\n|\r|\n/g, '^n');
    return /[:;,]/.test(encoded) ? `"${encoded}"` : encoded;
  }

  /** @param {string} value @returns {string} What RFC 6868 encoded, as it was */
  static #paramValue(value) {
    return value.replace(/\^(.)/g, (_, character) => (character === 'n' ? '\n' : character === "'" ? '"' : character === '^' ? '^' : `^${character}`));
  }

  /**
   * @param {string} line An unfolded content line
   * @returns {Ics.Property | null} Nothing if it is not one (no colon)
   */
  static #property(line) {
    const stop = line.search(/[;:]/);
    if (stop <= 0) return null;
    const name = line.slice(0, stop).toUpperCase();
    /** @type {Record<string, string>} */
    const params = {};
    let at = stop;
    while (line[at] === ';') {
      const equals = line.indexOf('=', at);
      const colon = line.indexOf(':', at);
      if (equals < 0 || (colon >= 0 && colon < equals)) return null;
      const key = line.slice(at + 1, equals).toUpperCase();
      /** @type {string[]} */
      const values = [];
      at = equals + 1;
      for (;;) {
        let value = '';
        if (line[at] === '"') {
          const close = line.indexOf('"', at + 1);
          if (close < 0) return null;
          value = line.slice(at + 1, close);
          at = close + 1;
        } else {
          const end = line.slice(at).search(/[,;:]/);
          if (end < 0) return null;
          value = line.slice(at, at + end);
          at += end;
        }
        values.push(Ics.#paramValue(value));
        if (line[at] !== ',') break;
        at++;
      }
      params[key] = values.join(',');
    }
    return line[at] === ':' ? { name, params, value: line.slice(at + 1) } : null;
  }

  /**
   * @param {string} text A file
   * @returns {Ics.Component[]} Its components at the top, normally one `VCALENDAR`, each with what is inside
   * @throws {Error} If the nesting is wrong: an `END` for what is not open, or a `BEGIN` never closed
   */
  static parse(text) {
    /** @type {Ics.Component[]} */
    const top = [];
    /** @type {Ics.Component[]} */
    const open = [];
    for (const line of Ics.unfold(text)) {
      const property = Ics.#property(line);
      if (!property) continue;
      if (property.name === 'BEGIN') {
        const component = { name: property.value.toUpperCase(), properties: [], components: [] };
        (open.length ? open[open.length - 1].components : top).push(component);
        open.push(component);
      } else if (property.name === 'END') {
        if (!open.length || open[open.length - 1].name !== property.value.toUpperCase()) throw new Error(`iCalendar: END:${property.value} does not close what is open`);
        open.pop();
      } else if (open.length) open[open.length - 1].properties.push(property);
    }
    if (open.length) throw new Error(`iCalendar: BEGIN:${open[open.length - 1].name} is never closed`);
    return top;
  }

  /**
   * @param {string} name
   * @param {string} value As the file has it: a `TEXT` value has to be escaped by the caller (`escape`)
   * @param {Record<string, string>} [params]
   * @returns {Ics.Property}
   */
  static property(name, value, params = {}) {
    return { name: name.toUpperCase(), params, value };
  }

  /**
   * @param {string} name
   * @param {Ics.Property[]} [properties]
   * @param {Ics.Component[]} [components]
   * @returns {Ics.Component}
   */
  static component(name, properties = [], components = []) {
    return { name: name.toUpperCase(), properties, components };
  }

  /**
   * @param {Ics.Component} component
   * @param {string} name
   * @returns {Ics.Property[]} Its properties with that name, in order
   */
  static all(component, name) {
    return component.properties.filter(property => property.name === name);
  }

  /**
   * @param {Ics.Component} component
   * @param {string} name
   * @returns {Ics.Property | undefined} The first property with that name
   */
  static first(component, name) {
    return component.properties.find(property => property.name === name);
  }

  /**
   * @param {Ics.Component} component
   * @returns {string[]} The folded lines of the component and what is inside it, with no line breaks
   */
  static lines(component) {
    const lines = [`BEGIN:${component.name}`];
    for (const { name, params, value } of component.properties) {
      lines.push(Ics.fold(`${name}${Object.entries(params).map(([key, text]) => `;${key}=${Ics.#paramText(text)}`).join('')}:${value}`));
    }
    for (const inner of component.components) lines.push(...Ics.lines(inner));
    lines.push(`END:${component.name}`);
    return lines;
  }

  /**
   * @param {Ics.Component | Ics.Component[]} components
   * @returns {string} The file, with the CRLF breaks the standard asks for and one at the end
   */
  static text(components) {
    return `${[components].flat().flatMap(Ics.lines).join('\r\n')}\r\n`;
  }
}
