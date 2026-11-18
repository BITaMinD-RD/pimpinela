// @ts-check

/**
 * Buscar en un texto sin que importen las mayusculas, los acentos ni las faltas pequeñas de ortografia: "valmorena"
 * encuentra "CAMP D´ESPORTS MPAL. VALLSOMBRA", y "futbol" encuentra "FÚTBOL".
 *
 * La consulta se parte en palabras y cada una tiene que estar en el texto. Una palabra esta si es el principio
 * de alguna palabra del texto, o si esta dentro de una, o si se parece lo bastante: una letra de mas, de menos, cambiada
 * o dos juntas al reves en las palabras de 4 a 6 letras, y dos faltas en las mas largas. Las cortas tienen que ser
 * exactas, que con tres letras casi todo se parece a todo.
 *
 * El resultado es un numero —cuanto menos, mejor— para poner primero lo que mas se parece, o null si no encaja.
 */
export class TextSearch {
  /**
   * Minusculas, sin acentos ni signos, y con las confusiones de siempre juntas (b y v, la h que no suena, el punt volat).
   *
   * @param {string} text
   * @returns {string}
   */
  static normalize(text) {
    return String(text ?? '')
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')   // á -> a, ç -> c, ñ -> n
      .replace(/[·.]/g, '')                                // col·legi -> collegi, mpal. -> mpal
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/v/g, 'b')
      .replace(/h/g, '')
      .trim();
  }

  /**
   * Las faltas que se perdonan a una palabra de esa longitud.
   *
   * @param {number} length
   * @returns {number}
   */
  static allowedMistakes(length) {
    return length <= 3 ? 0 : length <= 6 ? 1 : 2;
  }

  /**
   * Letras de mas, de menos, cambiadas o dos juntas al reves. Para en cuanto pasa del maximo.
   *
   * @param {string} a
   * @param {string} b
   * @param {number} max
   * @returns {number} La distancia, o max + 1 si es mayor
   */
  static distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;

    /** @type {number[][]} */
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;

    for (let i = 1; i <= a.length; i++) {
      let best = Infinity;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        best = Math.min(best, d[i][j]);
      }
      if (best > max) return max + 1;
    }
    return Math.min(d[a.length][b.length], max + 1);
  }

  /**
   * @param {string} word Una palabra de la consulta, ya normalizada
   * @param {string[]} words Las palabras del texto, ya normalizadas
   * @returns {number | null} 0 si es el principio de una palabra, 1 si esta dentro de una, 2 mas las faltas si se parece; null si no
   */
  static #wordScore(word, words) {
    let best = null;
    const allowed = TextSearch.allowedMistakes(word.length);

    for (const candidate of words) {
      let score = null;
      if (candidate.startsWith(word)) score = 0;
      else if (candidate.includes(word)) score = 1;
      else if (allowed) {
        // Con lo que se lleva escrito de la palabra, o con la palabra entera
        const prefix = TextSearch.distance(word, candidate.slice(0, word.length), allowed);
        const whole = TextSearch.distance(word, candidate, allowed);
        const mistakes = Math.min(prefix, whole);
        if (mistakes <= allowed) score = 2 + mistakes;
      }
      if (score !== null && (best === null || score < best)) best = score;
      if (best === 0) break;
    }
    return best;
  }

  /**
   * @param {string} query Lo que se escribe en el buscador
   * @param {string} text Donde se busca
   * @returns {number | null} Cuanto se parece (menos es mejor), o null si alguna palabra de la consulta no esta; una consulta vacia lo encuentra todo
   */
  static score(query, text) {
    const words = TextSearch.normalize(query).split(' ').filter(Boolean);
    if (!words.length) return 0;

    const haystack = TextSearch.normalize(text).split(' ').filter(Boolean);
    let total = 0;
    for (const word of words) {
      const score = TextSearch.#wordScore(word, haystack);
      if (score === null) return null;
      total += score;
    }
    return total;
  }

  /**
   * Lo que encaja, con lo que mas se parece primero y, a igual parecido, en el orden que traia.
   *
   * @template T
   * @param {T[]} items
   * @param {string} query
   * @param {(item: T) => string} textOf El texto de cada uno
   * @returns {T[]}
   */
  static filter(items, query, textOf) {
    return items
      .map((item, index) => ({ item, index, score: TextSearch.score(query, textOf(item)) }))
      .filter(r => r.score !== null)
      .sort((a, b) => /** @type {number} */ (a.score) - /** @type {number} */ (b.score) || a.index - b.index)
      .map(r => r.item);
  }
}
