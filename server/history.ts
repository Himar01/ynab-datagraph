// Historial de cambios (ACT-4). Va en el archivo de los ajustes, no en la copia de YNAB, que se borra y se reconstruye (ACT-5).

import { DatabaseSync } from 'node:sqlite';

import { countChanges } from './changes.ts';
import type { ChangeCounts, Changes } from './changes.ts';

export interface HistoryEntry {
  id: number;
  // Cuándo se actualizó. YNAB no dice cuándo se hizo cada cambio.
  at: string;
  counts: ChangeCounts;
}

export class HistoryStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec('CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, at TEXT NOT NULL, counts TEXT NOT NULL, changes TEXT NOT NULL)');
  }

  add(changes: Changes, at: Date): void {
    this.#db
      .prepare('INSERT INTO history (at, counts, changes) VALUES (?, ?, ?)')
      .run(at.toISOString(), JSON.stringify(countChanges(changes)), JSON.stringify(changes));
  }

  // De la más reciente a la más antigua.
  list(): HistoryEntry[] {
    const rows = this.#db.prepare('SELECT id, at, counts FROM history ORDER BY id DESC').all() as { id: number; at: string; counts: string }[];
    return rows.map(({ id, at, counts }) => ({ id, at, counts: JSON.parse(counts) as ChangeCounts }));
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
