// Plan mínimo para probar cálculos con pocos movimientos.

import { openDataset } from '../client/calc.ts';
import type { Model } from '../client/calc.ts';
import { loadDataset } from '../server/dataset.ts';
import { openReader, openWriter, saveExport } from '../server/db.ts';
import type { Settings } from '../server/settings.ts';
import type { Plan, Transaction } from '../server/ynab/types.ts';
import { temporaryFolder } from './helpers.ts';

export const TODAY = '2026-12-15';
export const MONTH = '2026-12';

export const account = (id: string, onBudget = true) => ({
  id, name: id, type: 'checking', on_budget: onBudget, closed: false,
  balance: 0, cleared_balance: 0, uncleared_balance: 0, deleted: false,
});
export const category = (id: string, group: string, internal = false) => ({
  id, category_group_id: group, name: internal ? 'Inflow: Ready to Assign' : id,
  hidden: false, internal, budgeted: 0, activity: 0, balance: 0, deleted: false,
});
let nextId = 0;
export const move = (date: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${nextId++}`, date, amount, cleared: 'cleared', approved: true, account_id: 'banco', deleted: false, ...extra,
});

export function withPlan(plan: Partial<Plan>, work: (model: Model) => void, settings?: Settings): void {
  const folder = temporaryFolder();
  const path = folder.path('test.sqlite');
  const writer = openWriter(path);
  saveExport(writer, {
    server_knowledge: 1,
    plan: {
      id: 'plan', name: 'P',
      accounts: [account('banco'), account('tarjeta'), account('fondo', false)],
      category_groups: [
        { id: 'interno', name: 'Internal', hidden: false, internal: true, deleted: false },
        { id: 'casa', name: 'A - Casa', hidden: false, internal: false, deleted: false },
        { id: 'futuro', name: 'C - Futuro', hidden: false, internal: false, deleted: false },
      ],
      categories: [category('ingresos', 'interno', true), category('comida', 'casa'), category('luz', 'casa'), category('invertir', 'futuro')],
      payees: [{ id: 'inicial', name: 'Starting Balance', deleted: false }, { id: 'tienda', name: 'Café Ñandú', deleted: false }],
      ...plan,
    },
  }, true, new Date());
  const reader = openReader(path);
  try {
    work(openDataset(loadDataset(reader, TODAY), settings));
  } finally {
    reader.close();
    writer.close();
    folder.remove();
  }
}
