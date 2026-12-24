// Consultas de la interfaz. Reciben siempre la conexión de solo lectura.

import type { DatabaseSync } from 'node:sqlite';

import { getMeta } from './db.ts';
import type { CurrencyFormat } from './ynab/types.ts';

export interface AccountRow {
  id: string;
  name: string;
  type: string;
  onBudget: boolean;
  closed: boolean;
  balance: number;
  // Suma de las transacciones guardadas. Debe coincidir con `balance`, que viene de YNAB.
  computedBalance: number;
}

export const ACCOUNTS_SQL = `
  SELECT a.id, a.name, a.type, a.on_budget, a.closed, a.balance,
         COALESCE(SUM(t.amount), 0) AS computed_balance
  FROM accounts a
  LEFT JOIN transactions t ON t.account_id = a.id AND t.deleted = 0
  WHERE a.deleted = 0
  GROUP BY a.id
  ORDER BY a.closed, a.on_budget DESC, a.name`;

// Cuentas cuyo saldo no es la suma de sus transacciones.
export const UNBALANCED_SQL = `SELECT COUNT(*) AS total FROM (${ACCOUNTS_SQL}) WHERE balance <> computed_balance`;

export const isBalanced = (db: DatabaseSync): boolean => (db.prepare(UNBALANCED_SQL).get() as { total: number }).total === 0;

// Transacciones divididas cuyas partes no suman el total.
export const BROKEN_SPLITS_SQL = `
  SELECT COUNT(*) AS total FROM (
    SELECT t.id
    FROM transactions t
    JOIN subtransactions s ON s.transaction_id = t.id AND s.deleted = 0
    WHERE t.deleted = 0
    GROUP BY t.id
    HAVING SUM(s.amount) <> t.amount
  )`;

export const SUMMARY_SQL = `
  SELECT COUNT(*) AS total, MIN(date) AS first_date, MAX(date) AS last_date
  FROM transactions WHERE deleted = 0`;

export function listAccounts(db: DatabaseSync): AccountRow[] {
  const rows = db.prepare(ACCOUNTS_SQL).all() as Record<string, string | number>[];
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    type: String(row.type),
    onBudget: row.on_budget === 1,
    closed: row.closed === 1,
    balance: Number(row.balance),
    computedBalance: Number(row.computed_balance),
  }));
}

export interface Overview {
  planName: string | null;
  currency: CurrencyFormat | null;
  transactions: number;
  firstDate: string | null;
  lastDate: string | null;
  brokenSplits: number;
  accounts: AccountRow[];
}

export function overview(db: DatabaseSync): Overview {
  const summary = db.prepare(SUMMARY_SQL).get() as {
    total: number;
    first_date: string | null;
    last_date: string | null;
  };
  const splits = db.prepare(BROKEN_SPLITS_SQL).get() as { total: number };
  const currency = getMeta(db, 'currency_format');
  return {
    planName: getMeta(db, 'plan_name'),
    currency: currency === null ? null : (JSON.parse(currency) as CurrencyFormat),
    transactions: summary.total,
    firstDate: summary.first_date,
    lastDate: summary.last_date,
    brokenSplits: splits.total,
    accounts: listAccounts(db),
  };
}
