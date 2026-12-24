// Movimientos tal como se ven en YNAB: también traspasos, saldos iniciales y cuentas de seguimiento.
// Los usan el registro de cada cuenta (MOV-6) y el historial de cambios (ACT-4).

import { tr } from './language.ts';

import type { DatabaseSync } from 'node:sqlite';

export interface Part {
  category: string;
  amount: number;
}

export interface Movement {
  id: string;
  date: string;
  // Con el signo de la cuenta: negativo si sale dinero.
  amount: number;
  payee: string;
  category: string;
  account: string;
  memo: string;
  // Solo si está dividido en varias categorías.
  parts?: Part[];
}

type Row = Record<string, string | number | null>;

const SELECT = `
  SELECT t.id, t.date, t.amount, t.memo, a.name AS account_name, p.name AS payee_name, target.name AS target_name,
         c.name AS category_name, c.internal AS category_internal
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN accounts target ON target.id = t.transfer_account_id
  LEFT JOIN payees p ON p.id = t.payee_id
  LEFT JOIN categories c ON c.id = t.category_id
  WHERE t.deleted = 0`;

const PARTS = `
  SELECT s.transaction_id, s.amount, s.memo, target.name AS target_name, c.name AS category_name, c.internal AS category_internal
  FROM subtransactions s
  JOIN transactions t ON t.id = s.transaction_id
  LEFT JOIN accounts target ON target.id = s.transfer_account_id
  LEFT JOIN categories c ON c.id = s.category_id
  WHERE s.deleted = 0`;

// Todos los de una cuenta, del más reciente al más antiguo.
export function loadRegister(db: DatabaseSync, accountId: string): Movement[] {
  const parts = new Map<string, Row[]>();
  for (const row of db.prepare(`${PARTS} AND t.account_id = ? ORDER BY s.id`).all(accountId) as Row[]) {
    const id = String(row.transaction_id);
    parts.set(id, [...(parts.get(id) ?? []), row]);
  }
  return (db.prepare(`${SELECT} AND t.account_id = ? ORDER BY t.date DESC, t.id`).all(accountId) as Row[]).map((row) =>
    toMovement(row, parts.get(String(row.id)) ?? []),
  );
}

// Los que existen de una lista de identificadores.
export function loadMovements(db: DatabaseSync, ids: Iterable<string>): Map<string, Movement> {
  const one = db.prepare(`${SELECT} AND t.id = ?`);
  const own = db.prepare(`${PARTS} AND t.id = ? ORDER BY s.id`);
  const found = new Map<string, Movement>();
  for (const id of ids) {
    const row = one.get(id) as Row | undefined;
    if (row) found.set(id, toMovement(row, own.all(id) as Row[]));
  }
  return found;
}

function toMovement(row: Row, parts: Row[]): Movement {
  const names = [...new Set(parts.map(categoryText))];
  return {
    id: String(row.id),
    date: String(row.date),
    amount: Number(row.amount),
    payee: row.target_name === null ? String(row.payee_name ?? tr('Sin beneficiario', 'No payee')) : transferText(row),
    category: parts.length > 0 ? names.join(' + ') : categoryText(row),
    account: String(row.account_name),
    memo: [row, ...parts].map((item) => item.memo).filter(Boolean).join(' · '),
    ...(parts.length > 0 && { parts: parts.map((part) => ({ category: categoryText(part), amount: Number(part.amount) })) }),
  };
}

const transferText = (row: Row): string => `${Number(row.amount) < 0 ? tr('Traspaso a', 'Transfer to') : tr('Traspaso desde', 'Transfer from')} ${row.target_name}`;

function categoryText(row: Row): string {
  const name = String(row.category_name ?? '');
  if (name === '' || (row.category_internal === 1 && name === 'Uncategorized')) return row.target_name === null ? tr('Sin categoría', 'Uncategorized') : tr('Traspaso', 'Transfer');
  return row.category_internal === 1 && name.startsWith('Inflow:') ? tr('Ingreso', 'Income') : name;
}
