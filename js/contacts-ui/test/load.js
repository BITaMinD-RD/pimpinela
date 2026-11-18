// Loads the library classes in Node: it imports their modules and gives back what they export, by name.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.join(import.meta.dirname, '..');
const ORDER = ['Floating', 'SourcesField', 'DetailsBlock', 'EntryList', 'MasterEditorView'];
// Lo que usa sin tenerlo dentro: la busqueda tolerante, el selector y las entradas con sus pertenencias (para lo que se hereda)
const OTHERS = [['text', 'TextSearch'], ['controls-ui', 'ComboBox'], ['controls-ui', 'BackClose'], ['controls-ui', 'AskEach'], ['controls-ui', 'ItemList'], ['contacts', 'Sources'], ['contacts', 'OrganizationsEntry'], ['contacts', 'Membership']]
  .map(([dir, name]) => path.join(ROOT, '..', dir, `${name}.js`));

let loaded = null;

/** @returns {Promise<Record<string, any>>} The classes, by name */
export async function load() {
  if (loaded) return loaded;
  loaded = {};
  for (const file of [...OTHERS, ...ORDER.map(name => path.join(ROOT, `${name}.js`))]) {
    Object.assign(loaded, await import(pathToFileURL(file).href));
  }
  return loaded;
}
