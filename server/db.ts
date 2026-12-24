// Copia local en SQLite. Se puede borrar y reconstruir desde YNAB en cualquier momento.

import { DatabaseSync } from 'node:sqlite';

import { tr } from './language.ts';
import type { Plan, PlanExport } from './ynab/types.ts';

// Al cambiar las tablas se sube este número y la copia local se reconstruye.
const SCHEMA_VERSION = 1;

type Row = Record<string, unknown>;

interface Table {
  key: string[];
  columns: Record<string, string>;
}

const TABLES: Record<string, Table> = {
  accounts: {
    key: ['id'],
    columns: {
      id: 'TEXT NOT NULL',
      name: 'TEXT NOT NULL',
      type: 'TEXT NOT NULL',
      on_budget: 'INTEGER NOT NULL',
      closed: 'INTEGER NOT NULL',
      balance: 'INTEGER NOT NULL',
      cleared_balance: 'INTEGER NOT NULL',
      uncleared_balance: 'INTEGER NOT NULL',
      deleted: 'INTEGER NOT NULL',
    },
  },
  category_groups: {
    key: ['id'],
    columns: {
      id: 'TEXT NOT NULL',
      name: 'TEXT NOT NULL',
      hidden: 'INTEGER NOT NULL',
      internal: 'INTEGER NOT NULL',
      deleted: 'INTEGER NOT NULL',
    },
  },
  categories: {
    key: ['id'],
    columns: {
      id: 'TEXT NOT NULL',
      category_group_id: 'TEXT NOT NULL',
      name: 'TEXT NOT NULL',
      hidden: 'INTEGER NOT NULL',
      internal: 'INTEGER NOT NULL',
      deleted: 'INTEGER NOT NULL',
    },
  },
  payees: {
    key: ['id'],
    columns: {
      id: 'TEXT NOT NULL',
      name: 'TEXT NOT NULL',
      transfer_account_id: 'TEXT',
      deleted: 'INTEGER NOT NULL',
    },
  },
  months: {
    key: ['month'],
    columns: {
      month: 'TEXT NOT NULL',
      income: 'INTEGER NOT NULL',
      budgeted: 'INTEGER NOT NULL',
      activity: 'INTEGER NOT NULL',
      to_be_budgeted: 'INTEGER NOT NULL',
      age_of_money: 'INTEGER',
      deleted: 'INTEGER NOT NULL',
    },
  },
  month_categories: {
    key: ['month', 'category_id'],
    columns: {
      month: 'TEXT NOT NULL',
      category_id: 'TEXT NOT NULL',
      budgeted: 'INTEGER NOT NULL',
      activity: 'INTEGER NOT NULL',
      balance: 'INTEGER NOT NULL',
      deleted: 'INTEGER NOT NULL',
    },
  },
  transactions: {
    key: ['id'],
    columns: {
      id: 'TEXT NOT NULL',
      date: 'TEXT NOT NULL',
      amount: 'INTEGER NOT NULL',
      memo: 'TEXT',
      cleared: 'TEXT NOT NULL',
      approved: 'INTEGER NOT NULL',
      flag_color: 'TEXT',
      account_id: 'TEXT NOT NULL',
      payee_id: 'TEXT',
      category_id: 'TEXT',
      transfer_account_id: 'TEXT',
      transfer_transaction_id: 'TEXT',
      deleted: 'INTEGER NOT NULL',
    },
  },
  subtransactions: {
    key: ['id'],
    columns: {
      id: 'TEXT NOT NULL',
      transaction_id: 'TEXT NOT NULL',
      amount: 'INTEGER NOT NULL',
      memo: 'TEXT',
      payee_id: 'TEXT',
      category_id: 'TEXT',
      transfer_account_id: 'TEXT',
      deleted: 'INTEGER NOT NULL',
    },
  },
  scheduled_transactions: {
    key: ['id'],
    columns: {
      id: 'TEXT NOT NULL',
      date_first: 'TEXT NOT NULL',
      date_next: 'TEXT NOT NULL',
      frequency: 'TEXT NOT NULL',
      amount: 'INTEGER NOT NULL',
      memo: 'TEXT',
      account_id: 'TEXT NOT NULL',
      payee_id: 'TEXT',
      category_id: 'TEXT',
      transfer_account_id: 'TEXT',
      deleted: 'INTEGER NOT NULL',
    },
  },
};

const INDEXES = [
  'CREATE INDEX transactions_date ON transactions (date)',
  'CREATE INDEX transactions_account ON transactions (account_id)',
  'CREATE INDEX subtransactions_parent ON subtransactions (transaction_id)',
];

export function schemaSql(): string[] {
  const tables = Object.entries(TABLES).map(([name, table]) => {
    const columns = Object.entries(table.columns).map(([column, type]) => `${column} ${type}`);
    return `CREATE TABLE ${name} (${columns.join(', ')}, PRIMARY KEY (${table.key.join(', ')}))`;
  });
  return ['CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)', ...tables, ...INDEXES];
}

export function upsertSql(name: string): string {
  const table = TABLES[name];
  if (table === undefined) throw new Error(tr(`Tabla desconocida: ${name}`, `Unknown table: ${name}`));
  const columns = Object.keys(table.columns);
  const updates = columns
    .filter((column) => !table.key.includes(column))
    .map((column) => `${column} = excluded.${column}`);
  return (
    `INSERT INTO ${name} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) ` +
    `ON CONFLICT (${table.key.join(', ')}) DO UPDATE SET ${updates.join(', ')}`
  );
}

// Conexión de escritura. Solo la usa el sincronizador, y solo sobre la copia local.
export function openWriter(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (version !== SCHEMA_VERSION) rebuildSchema(db);
  return db;
}

// Conexión de los gráficos: SQLite rechaza cualquier escritura hecha desde ella.
export function openReader(path: string): DatabaseSync {
  return new DatabaseSync(path, { readOnly: true });
}

function rebuildSchema(db: DatabaseSync): void {
  inTransaction(db, () => {
    for (const name of ['meta', ...Object.keys(TABLES)]) db.exec(`DROP TABLE IF EXISTS ${name}`);
    for (const statement of schemaSql()) db.exec(statement);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

export function inTransaction(db: DatabaseSync, work: () => void): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    work();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function getMeta(db: DatabaseSync, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setMeta(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

// Guarda una respuesta de YNAB. Los datos y el número de versión van en la misma transacción:
// si algo falla, no se guarda nada y la próxima sincronización vuelve a pedir esos cambios.
// `watch` mira la copia antes de tocarla. Lo que devuelve se ejecuta con todo guardado y aún sin confirmar:
// si falla, tampoco se guardan los datos.
export function saveExport(db: DatabaseSync, data: PlanExport, full: boolean, now: Date, watch?: () => () => void): void {
  const { plan } = data;
  inTransaction(db, () => {
    const beforeCommit = watch?.();
    if (full) {
      // El resultado de la última revisión semanal se queda: puede que aún no se haya visto (ACT-12).
      db.exec("DELETE FROM meta WHERE key <> 'weekly'");
      for (const name of Object.keys(TABLES)) db.exec(`DELETE FROM ${name}`);
    }
    for (const [name, rows] of Object.entries(rowsByTable(plan))) upsert(db, name, rows);
    setMeta(db, 'plan_id', plan.id);
    setMeta(db, 'plan_name', plan.name);
    if (plan.currency_format) setMeta(db, 'currency_format', JSON.stringify(plan.currency_format));
    setMeta(db, 'server_knowledge', String(data.server_knowledge));
    setMeta(db, 'synced_at', now.toISOString());
    if (full) setMeta(db, 'full_at', now.toISOString());
    beforeCommit?.();
  });
}

// Pone los nombres nuevos en la copia que se va a sustituir.
export function saveNames(db: DatabaseSync, plan: Plan): void {
  const rows = rowsByTable(plan);
  for (const name of ['accounts', 'category_groups', 'categories', 'payees']) upsert(db, name, rows[name]!);
}

function rowsByTable(plan: Plan): Record<string, object[]> {
  const months = plan.months ?? [];
  return {
    accounts: plan.accounts ?? [],
    category_groups: plan.category_groups ?? [],
    categories: plan.categories ?? [],
    payees: plan.payees ?? [],
    months,
    month_categories: months.flatMap((month) =>
      (month.categories ?? []).map((category) => ({
        month: month.month,
        category_id: category.id,
        budgeted: category.budgeted,
        activity: category.activity,
        balance: category.balance,
        deleted: category.deleted,
      })),
    ),
    transactions: plan.transactions ?? [],
    subtransactions: plan.subtransactions ?? [],
    scheduled_transactions: plan.scheduled_transactions ?? [],
  };
}

function upsert(db: DatabaseSync, name: string, rows: object[]): void {
  if (rows.length === 0) return;
  const columns = Object.keys(TABLES[name]!.columns);
  const statement = db.prepare(upsertSql(name));
  for (const row of rows) {
    statement.run(...columns.map((column) => toSql((row as Row)[column])));
  }
}

function toSql(value: unknown): string | number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'string') return value;
  throw new Error(tr('YNAB devolvió un valor con un formato inesperado', 'YNAB returned a value in an unexpected format'));
}
