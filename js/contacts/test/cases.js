import { readFileSync } from 'node:fs';

/** Donde estan los casos de cumplimiento: los del contrato, en `spec/` de este repositorio, o el fichero que diga la variable `ROSETTA_CASES` */
export const CASES_PATH = process.env.ROSETTA_CASES || new URL('../../../spec/compliance/cases.json', import.meta.url);

/** @returns {any} El contenido de `cases.json` */
export function loadCases() {
  return JSON.parse(readFileSync(CASES_PATH, 'utf8'));
}
