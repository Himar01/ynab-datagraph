// Ajustes propios de la app. Van en un archivo distinto de la copia de YNAB, que se borra y se reconstruye.
// Es lo único que se puede guardar desde el navegador, y nunca llega a YNAB.

import { DatabaseSync } from 'node:sqlite';

import { tr } from './language.ts';
import { VisibleError } from './errors.ts';

export interface Settings {
  // Identificadores de los grupos que no cuentan como gasto (AJU-1).
  aside: string[];
  // Nombre de cada clase, por su letra (AJU-2).
  classNames: Record<string, string>;
  // Categorías que se siguen en Patrimonio (PAT-5). Vacío: las que más disponible tienen.
  follow: string[];
}

const MAX_ITEMS = 200;
const MAX_NAME = 40;

export class SettingsStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec('CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL)');
  }

  read(): Settings {
    const row = this.#db.prepare('SELECT value FROM settings WHERE id = 1').get() as { value: string } | undefined;
    return row === undefined ? { aside: [], classNames: {}, follow: [] } : checkSettings(JSON.parse(row.value));
  }

  save(value: unknown): Settings {
    const settings = checkSettings(value);
    this.#db
      .prepare('INSERT INTO settings (id, value) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET value = excluded.value')
      .run(JSON.stringify(settings));
    return settings;
  }

  close(): void {
    this.#db.close();
  }
}

const isIdList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= MAX_ITEMS && value.every((id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id));

// Devuelve solo los campos conocidos: lo demás no se guarda.
export function checkSettings(value: unknown): Settings {
  // Los guardados antes de la v0.9 no tienen `follow`.
  const { aside, classNames, follow = [] } = (value ?? {}) as Record<string, unknown>;
  const invalid = new VisibleError(tr('Los ajustes no tienen el formato esperado.', 'The settings do not have the expected format.'));
  if (!isIdList(aside) || !isIdList(follow)) throw invalid;
  if (typeof classNames !== 'object' || classNames === null || Array.isArray(classNames)) throw invalid;
  const names = Object.entries(classNames);
  if (names.length > MAX_ITEMS) throw invalid;
  if (!names.every(([letter, name]) => /^\p{L}{1,3}$/u.test(letter) && typeof name === 'string' && name.length <= MAX_NAME)) throw invalid;
  return {
    aside: [...new Set(aside)],
    follow: [...new Set(follow)],
    classNames: Object.fromEntries(names.map(([letter, name]) => [letter, (name as string).trim()]).filter(([, name]) => name !== '')),
  };
}
