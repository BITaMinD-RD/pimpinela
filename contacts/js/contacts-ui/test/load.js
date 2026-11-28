// Loads the library classes in Node: it imports their modules and gives back what they export, by name.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.join(import.meta.dirname, '..');
const ORDER = ['Floating', 'SourcesField', 'DetailsBlock', 'EntryList', 'MasterEditorView'];
// What it uses without having it inside: the tolerant search, the selector and the entries with their memberships (for what is inherited)
const OTHERS = [['text', 'TextSearch'], ['history', 'BackClose'], ['contacts', 'OrganizationsEntry'], ['contacts', 'Membership']]
  .map(([dir, name]) => path.join(ROOT, '..', dir, `${name}.js`));
// and what the entries share with the other packages, from core (`pimpinela-core/Sources.js` for the modules, a path for this loader)
OTHERS.splice(2, 0, path.join(ROOT, '..', '..', '..', 'core', 'js', 'Sources.js'));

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
