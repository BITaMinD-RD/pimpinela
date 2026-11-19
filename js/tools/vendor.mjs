#!/usr/bin/env node
/**
 * Generates the copies in js/ that come from webutils and webawesome-extras, which live next to this repository (`../../webutils`, `../../webawesome-extras`):
 * the components (webawesome-extras), the text search, the form behaviours and the history behaviour (webutils) that contacts-ui imports, as `../webawesome-extras/` and `../text/`, the same relative paths it has in every application.
 *
 * A copy is not edited by hand: it is changed in its repository, committed there and generated again with this. Each one has a MANIFEST.json
 * with the commit it comes from and the hash of every file; tools/test/Manifest.test.js fails if anything differs.
 * The work (copy, write the manifest, refuse to copy from a repository with uncommitted changes) is in vendor/Vendor.js, which is
 * itself a generated copy of webutils; here there is only the list of what is taken.
 *
 * Usage: node tools/vendor.mjs                      (all)
 *        node tools/vendor.mjs webawesome-extras    (only that one)
 *        node tools/vendor.mjs webutils=/other/path (a repository somewhere else; or the variable VENDOR_WEBUTILS)
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../vendor/Vendor.js';

/** The root of what is generated: the `js/` folder */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** @type {import('../vendor/Vendor.js').Copy[]} */
export const COPIES = [
  { repo: 'webutils', path: 'js/vendor', out: 'vendor' },
  { repo: 'webawesome-extras', path: 'js/webawesome-extras', out: 'webawesome-extras' },
  { repo: 'webutils', path: 'js/text', out: 'text' },
  { repo: 'webutils', path: 'js/forms', out: 'forms' },
  { repo: 'webutils', path: 'js/history', out: 'history' },
];

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run(COPIES, ROOT, process.argv.slice(2), join(ROOT, '..', '..'));
