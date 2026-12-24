// Historial de cambios (ACT-4). Va en el archivo de los ajustes, no en la copia de YNAB, que se borra y se reconstruye (ACT-5).

import { DatabaseSync } from 'node:sqlite';

import { countChanges } from './changes.ts';
import type { ChangeCounts, Changes } from './changes.ts';

export interface HistoryEntry {
  id: number;
  // Cuándo se actualizó. YNAB no dice cuándo se hizo cada cambio.
  at: string;
  counts: ChangeCounts;
  // La hizo el servidor en la revisión semanal (ACT-9), no el usuario.
  weekly: boolean;
}

export class HistoryStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec('CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, at TEXT NOT NULL, counts TEXT NOT NULL, changes TEXT NOT NULL, weekly INTEGER)');
    // Los historiales anteriores a la v1.5 no tienen esa columna.
    const columns = this.#db.prepare('PRAGMA table_info(history)').all() as { name: string }[];
    if (!columns.some((column) => column.name === 'weekly')) this.#db.exec('ALTER TABLE history ADD COLUMN weekly INTEGER');
  }

  // Devuelve su número, para poder leerla después.
  add(changes: Changes, at: Date, weekly = false): number {
    const { lastInsertRowid } = this.#db
      .prepare('INSERT INTO history (at, counts, changes, weekly) VALUES (?, ?, ?, ?)')
      .run(at.toISOString(), JSON.stringify(countChanges(changes)), JSON.stringify(changes), weekly ? 1 : null);
    return Number(lastInsertRowid);
  }

  // De la más reciente a la más antigua.
  list(): HistoryEntry[] {
    const rows = this.#db.prepare('SELECT id, at, counts, weekly FROM history ORDER BY id DESC').all() as { id: number; at: string; counts: string; weekly: number | null }[];
    return rows.map(({ id, at, counts, weekly }) => ({ id, at, counts: JSON.parse(counts) as ChangeCounts, weekly: weekly === 1 }));
  }

  read(id: number): Changes | null {
    const row = this.#db.prepare('SELECT changes FROM history WHERE id = ?').get(id) as { changes: string } | undefined;
    return row === undefined ? null : (JSON.parse(row.changes) as Changes);
  }

  clear(): void {
    this.#db.exec('DELETE FROM history');
  }

  close(): void {
    this.#db.close();
  }
}
