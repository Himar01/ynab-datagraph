// Qué ha cambiado en YNAB desde la última actualización (ACT-3 y ACT-4).
// YNAB solo dice cómo queda cada cosa: se mira la copia local antes y después de guardar la respuesta.

import type { DatabaseSync } from 'node:sqlite';

import { saveNames } from './db.ts';
import { loadMovements } from './movements.ts';
import type { Movement } from './movements.ts';
import type { Plan } from './ynab/types.ts';

export interface Assignment {
  month: string;
  category: string;
  before: number;
  after: number;
}

export interface Changes {
  added: Movement[];
  edited: { before: Movement; after: Movement }[];
  removed: Movement[];
  assigned: Assignment[];
  // Movimientos de una descarga completa, que no se compara con nada.
  downloaded: number;
}

export type ChangeCounts = Record<keyof Changes, number>;

export const countChanges = (changes: Changes): ChangeCounts => ({
  added: changes.added.length,
  edited: changes.edited.length,
  removed: changes.removed.length,
  assigned: changes.assigned.length,
  downloaded: changes.downloaded,
});

interface Snapshot {
  movements: Map<string, Movement>;
  // Asignado en cada mes y categoría.
  assigned: Map<string, Assignment>;
}

// Prepara la comparación con lo que hay antes de guardar. La función que devuelve se llama después de guardar.
// Con el plan completo, lo que no viene es que ya no está en YNAB (ACT-8).
export function watchChanges(db: DatabaseSync, plan: Plan, full = false): () => Changes {
  // Un nombre nuevo no es un cambio en cada movimiento que lo lleva. Tampoco lo es al pedir solo los cambios.
  if (full) saveNames(db, plan);
  const own = full ? (db.prepare('SELECT id, transfer_transaction_id FROM transactions WHERE deleted = 0').all() as { id: string; transfer_transaction_id: string | null }[]) : [];
  const listed = [...own, ...(plan.transactions ?? [])];
  // Si cambia una parte de un movimiento dividido, YNAB puede enviar solo esa parte.
  const ids = new Set([...listed.map((item) => item.id), ...(plan.subtransactions ?? []).map((item) => item.transaction_id)]);
  const partners = new Map(listed.map((item) => [item.id, item.transfer_transaction_id]));
  const cells = (plan.months ?? []).flatMap((month) => (month.categories ?? []).map((category) => [month.month, category.id] as const));

  const look = (): Snapshot => {
    const assigned = new Map<string, Assignment>();
    const cell = db.prepare(`
      SELECT m.budgeted, c.name FROM month_categories m
      JOIN categories c ON c.id = m.category_id AND c.internal = 0
      WHERE m.month = ? AND m.category_id = ? AND m.deleted = 0`);
    for (const [month, id] of cells) {
      const row = cell.get(month, id) as { budgeted: number; name: string } | undefined;
      if (row) assigned.set(`${month} ${id}`, { month: month.slice(0, 7), category: row.name, before: row.budgeted, after: row.budgeted });
    }
    return { movements: loadMovements(db, ids), assigned };
  };

  const before = look();
  return () => compare(before, look(), partners);
}

export const fullDownload = (db: DatabaseSync): Changes => ({
  added: [], edited: [], removed: [], assigned: [],
  downloaded: (db.prepare('SELECT COUNT(*) AS total FROM transactions WHERE deleted = 0').get() as { total: number }).total,
});

function compare(before: Snapshot, after: Snapshot, partners: Map<string, string | null | undefined>): Changes {
  const added = [...after.movements.values()].filter((item) => !before.movements.has(item.id));
  const removed = [...before.movements.values()].filter((item) => !after.movements.has(item.id));
  const edited = [...after.movements.values()].flatMap((item) => {
    const old = before.movements.get(item.id);
    return old && JSON.stringify(old) !== JSON.stringify(item) ? [{ before: old, after: item }] : [];
  });

  // Un traspaso son dos movimientos, uno por cuenta: se cuenta una vez, por el lado del que sale el dinero.
  const once = <T>(list: T[], of: (item: T) => Movement): T[] => {
    const ids = new Set(list.map((item) => of(item).id));
    return list
      .filter((item) => of(item).amount <= 0 || !ids.has(partners.get(of(item).id) ?? ''))
      .sort((a, b) => of(b).date.localeCompare(of(a).date) || of(a).amount - of(b).amount);
  };

  const assigned = [...new Set([...before.assigned.keys(), ...after.assigned.keys()])]
    .map((key): Assignment => {
      const [old, now] = [before.assigned.get(key), after.assigned.get(key)];
      return { ...(now ?? old)!, before: old?.before ?? 0, after: now?.after ?? 0 };
    })
    .filter((item) => item.before !== item.after)
    .sort((a, b) => b.month.localeCompare(a.month) || Math.abs(b.after - b.before) - Math.abs(a.after - a.before));

  return {
    added: once(added, (item) => item),
    edited: once(edited, (item) => item.after),
    removed: once(removed, (item) => item),
    assigned,
    downloaded: 0,
  };
}
