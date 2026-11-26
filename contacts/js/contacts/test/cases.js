import { readFileSync } from 'node:fs';

/** Where the compliance cases are: those of the contract, in `spec/` of this repository, or the file named by the variable `ROSETTA_CASES` */
export const CASES_PATH = process.env.ROSETTA_CASES || new URL('../../../spec/compliance/cases.json', import.meta.url);

/** @returns {any} El contenido de `cases.json` */
export function loadCases() {
  return JSON.parse(readFileSync(CASES_PATH, 'utf8'));
}
