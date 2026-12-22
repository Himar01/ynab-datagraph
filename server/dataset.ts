// Decide qué movimientos son ingreso o gasto y prepara los datos para el navegador, que filtra y suma.
// Trabaja sobre la copia local, siempre con la conexión de solo lectura.
//
// Reglas:
// - Cada parte de una transacción dividida cuenta por separado y el total no se suma otra vez.
// - Mover dinero entre cuentas del presupuesto no es ingreso ni gasto. Pagar la tarjeta tampoco.
// - Enviar dinero a una cuenta de fuera del presupuesto sí es gasto.
// - Los reembolsos restan gasto.
// - Los saldos iniciales y los ajustes solo afectan al patrimonio.

import type { DatabaseSync } from 'node:sqlite';

// Identifica lo que no tiene categoría o beneficiario.
export const NONE = 'none';

export interface AccountData {
  id: string;
  name: string;
  type: string;
  onBudget: boolean;
  // Suma de sus movimientos en cada mes.
  changes: Record<string, number>;
}

// Fecha, si es ingreso, importe, nota y posición de su cuenta, categoría y beneficiario.
// En los gastos el importe es positivo.
export type PackedFlow = [
  date: string, isIncome: 0 | 1, amount: number, memo: string | null, account: number, category: number, payee: number,
];

export interface Dataset {
  today: string;
  accounts: AccountData[];
  groups: { id: string; name: string }[];
  categories: { id: string; name: string; groupId: string }[];
  payees: { id: string; name: string }[];
  flows: PackedFlow[];
}

const FLOWS_SQL = `
  WITH lines AS (
    SELECT t.date, t.amount, t.memo, t.account_id, t.payee_id, t.category_id, t.transfer_account_id,
           t.payee_id AS parent_payee_id
    FROM transactions t
    WHERE t.deleted = 0
      AND NOT EXISTS (SELECT 1 FROM subtransactions s WHERE s.transaction_id = t.id AND s.deleted = 0)
    UNION ALL
    SELECT t.date, s.amount, COALESCE(s.memo, t.memo), t.account_id, COALESCE(s.payee_id, t.payee_id),
           s.category_id, s.transfer_account_id, t.payee_id
    FROM subtransactions s
    JOIN transactions t ON t.id = s.transaction_id
    WHERE t.deleted = 0 AND s.deleted = 0
  )
  SELECT l.date, l.amount, l.memo, l.account_id,
         l.payee_id, p.name AS payee_name,
         l.category_id, c.name AS category_name,
         c.category_group_id AS group_id, g.name AS group_name,
         (c.internal = 1 AND c.name LIKE 'Inflow:%') AS is_income,
         (c.id IS NULL OR (c.internal = 1 AND c.name = 'Uncategorized')) AS is_uncategorized
  FROM lines l
  JOIN accounts a ON a.id = l.account_id AND a.on_budget = 1
  LEFT JOIN accounts target ON target.id = l.transfer_account_id
  LEFT JOIN payees p ON p.id = l.payee_id
  LEFT JOIN payees parent ON parent.id = l.parent_payee_id
  LEFT JOIN categories c ON c.id = l.category_id
  LEFT JOIN category_groups g ON g.id = c.category_group_id
  WHERE l.date <= ?
    AND (l.transfer_account_id IS NULL OR target.on_budget = 0)
    AND COALESCE(parent.name, '') NOT IN
        ('Starting Balance', 'Manual Balance Adjustment', 'Reconciliation Balance Adjustment')
  ORDER BY l.date`;

const ACCOUNTS_SQL = `
  SELECT id, name, type, on_budget FROM accounts ORDER BY closed, on_budget DESC, name`;

const CHANGES_SQL = `
  SELECT t.account_id, substr(t.date, 1, 7) AS month, SUM(t.amount) AS amount
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id AND a.deleted = 0
  WHERE t.deleted = 0 AND t.date <= ?
  GROUP BY t.account_id, month
  ORDER BY month`;

type Row = Record<string, string | number | null>;

export function loadDataset(db: DatabaseSync, today: string): Dataset {
  const accounts = new Map<string, AccountData>();
  for (const row of db.prepare(ACCOUNTS_SQL).all() as Row[]) {
    const id = String(row.id);
    accounts.set(id, { id, name: String(row.name), type: String(row.type), onBudget: row.on_budget === 1, changes: {} });
  }
  for (const row of db.prepare(CHANGES_SQL).all(today) as Row[]) {
    const account = accounts.get(String(row.account_id));
    if (account) account.changes[String(row.month)] = Number(row.amount);
  }

  const accountPosition = new Map([...accounts.keys()].map((id, position) => [id, position]));
  const groups = positions<Dataset['groups'][number]>();
  const categories = positions<Dataset['categories'][number]>();
  const payees = positions<Dataset['payees'][number]>();

  const flows = (db.prepare(FLOWS_SQL).all(today) as Row[]).map((row): PackedFlow => {
    const income = row.is_income === 1;
    const uncategorized = row.is_uncategorized === 1;
    const groupId = uncategorized ? NONE : String(row.group_id);
    groups.of({ id: groupId, name: uncategorized ? 'Sin categoría' : String(row.group_name) });
    return [
      String(row.date),
      income ? 1 : 0,
      income ? Number(row.amount) : 0 - Number(row.amount),
      row.memo === null ? null : String(row.memo),
      accountPosition.get(String(row.account_id))!,
      categories.of({
        id: uncategorized ? NONE : String(row.category_id),
        name: uncategorized ? 'Sin categoría' : String(row.category_name),
        groupId,
      }),
      payees.of(
        row.payee_name === null
          ? { id: NONE, name: 'Sin beneficiario' }
          : { id: String(row.payee_id), name: String(row.payee_name) },
      ),
    ];
  });

  return {
    today,
    accounts: [...accounts.values()],
    groups: groups.list,
    categories: categories.list,
    payees: payees.list,
    flows,
  };
}

// Lista sin repetidos que da la posición de cada elemento.
function positions<T extends { id: string }>() {
  const list: T[] = [];
  const known = new Map<string, number>();
  const of = (item: T): number => {
    let position = known.get(item.id);
    if (position === undefined) {
      position = list.push(item) - 1;
      known.set(item.id, position);
    }
    return position;
  };
  return { list, of };
}
