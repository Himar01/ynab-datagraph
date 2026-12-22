// Cálculos de los gráficos. Trabajan sobre la copia local, siempre con la conexión de solo lectura.
//
// Reglas:
// - Cada parte de una transacción dividida cuenta por separado y el total no se suma otra vez.
// - Mover dinero entre cuentas del presupuesto no es ingreso ni gasto. Pagar la tarjeta tampoco.
// - Enviar dinero a una cuenta de fuera del presupuesto sí es gasto.
// - Los reembolsos restan gasto.
// - Los saldos iniciales y los ajustes solo afectan al patrimonio.

import type { DatabaseSync } from 'node:sqlite';

export type Breakdown = 'group' | 'category' | 'payee';

// Un movimiento que cuenta como ingreso o gasto. En los gastos, `amount` es positivo.
export interface Flow {
  date: string;
  kind: 'income' | 'spending';
  amount: number;
  account: string;
  memo: string | null;
  groupId: string;
  groupName: string;
  categoryId: string;
  categoryName: string;
  payeeId: string;
  payeeName: string;
}

export interface Series {
  id: string;
  name: string;
  values: number[];
}

export interface Pace {
  // Gasto acumulado por día: el mes actual llega hasta hoy y la media, hasta fin de mes.
  current: number[];
  average: number[];
  averageMonths: number;
}

export interface Charts {
  today: string;
  months: string[];
  groups: { id: string; name: string }[];
  summary: {
    income: number;
    spending: number;
    averageIncome: number | null;
    averageSpending: number | null;
    typicalSpendingToDate: number | null;
    averageMonths: number;
  };
  spending: { series: Series[]; total: number[] };
  pace: Pace;
  netWorth: { accounts: Series[]; total: number[] };
}

export interface ChartFilter {
  months: number | null;
  groupId: string | null;
  by: Breakdown;
}

export interface DetailFilter {
  month: string;
  groupId: string | null;
  by: Breakdown;
  seriesId: string;
}

const NONE = 'none';
export const OTHER = 'other';
const MAX_SERIES = 7;
const AVERAGE_MONTHS = 6;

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
  SELECT l.date, l.amount, l.memo, a.name AS account,
         l.payee_id, p.name AS payee_name,
         l.category_id, c.name AS category_name,
         c.category_group_id AS group_id, g.name AS group_name,
         (c.internal = 1 AND c.name LIKE 'Inflow:%') AS is_income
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

const BALANCES_SQL = `
  SELECT a.id, a.name, substr(t.date, 1, 7) AS month, SUM(t.amount) AS amount
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  WHERE t.deleted = 0 AND a.deleted = 0 AND t.date <= ?
  GROUP BY a.id, month
  ORDER BY a.on_budget DESC, a.name, month`;

type Row = Record<string, string | number | null>;

export function loadFlows(db: DatabaseSync, today: string): Flow[] {
  const rows = db.prepare(FLOWS_SQL).all(today) as Row[];
  return rows.map((row) => {
    const income = row.is_income === 1;
    const uncategorized = row.category_name === null;
    return {
      date: String(row.date),
      kind: income ? 'income' : 'spending',
      amount: income ? Number(row.amount) : 0 - Number(row.amount),
      account: String(row.account),
      memo: row.memo === null ? null : String(row.memo),
      groupId: uncategorized ? NONE : String(row.group_id),
      groupName: uncategorized ? 'Sin categoría' : String(row.group_name),
      categoryId: uncategorized ? NONE : String(row.category_id),
      categoryName: uncategorized ? 'Sin categoría' : String(row.category_name),
      payeeId: row.payee_name === null ? NONE : String(row.payee_id),
      payeeName: row.payee_name === null ? 'Sin beneficiario' : String(row.payee_name),
    };
  });
}

export function buildCharts(db: DatabaseSync, today: string, filter: ChartFilter): Charts {
  const flows = loadFlows(db, today);
  const netWorth = buildNetWorth(db, today);
  const current = today.slice(0, 7);
  const first = netWorth.firstMonth ?? current;
  const allMonths = monthsBetween(first, current);
  const months = filter.months === null ? allMonths : allMonths.slice(-filter.months);

  const spending = flows.filter((flow) => flow.kind === 'spending');
  const inGroup = spending.filter((flow) => filter.groupId === null || flow.groupId === filter.groupId);
  const fullMonths = allMonths.slice(0, -1).slice(-AVERAGE_MONTHS);
  const overallPace = buildPace(spending, today, fullMonths);

  const average = (items: Flow[]): number | null =>
    fullMonths.length === 0 ? null : Math.round(sumByMonth(items, fullMonths).reduce(add, 0) / fullMonths.length);
  const income = flows.filter((flow) => flow.kind === 'income');

  return {
    today,
    months,
    groups: listGroups(spending),
    summary: {
      income: sumByMonth(income, [current])[0]!,
      spending: sumByMonth(spending, [current])[0]!,
      averageIncome: average(income),
      averageSpending: average(spending),
      typicalSpendingToDate: fullMonths.length === 0 ? null : overallPace.average[overallPace.current.length - 1]!,
      averageMonths: fullMonths.length,
    },
    spending: { series: buildSeries(inGroup, filter.by, months), total: sumByMonth(inGroup, months) },
    pace: buildPace(inGroup, today, fullMonths),
    netWorth: netWorth.forMonths(months),
  };
}

// Los gastos que hay detrás de un dato del gráfico.
export function listDetail(db: DatabaseSync, today: string, filter: DetailFilter): Flow[] {
  const inGroup = loadFlows(db, today).filter(
    (flow) => flow.kind === 'spending' && (filter.groupId === null || flow.groupId === filter.groupId),
  );
  const main = new Set(rankSeries(inGroup, filter.by).map((series) => series.id));
  return inGroup.filter((flow) => {
    if (!flow.date.startsWith(filter.month)) return false;
    const { id } = seriesOf(flow, filter.by);
    return filter.seriesId === OTHER ? !main.has(id) : id === filter.seriesId;
  });
}

function seriesOf(flow: Flow, by: Breakdown): { id: string; name: string } {
  if (by === 'group') return { id: flow.groupId, name: flow.groupName };
  if (by === 'category') return { id: flow.categoryId, name: flow.categoryName };
  return { id: flow.payeeId, name: flow.payeeName };
}

// El orden sale de todo el histórico, no del periodo elegido: así cada serie conserva su color al filtrar.
function rankSeries(flows: Flow[], by: Breakdown): { id: string; name: string }[] {
  const totals = new Map<string, { id: string; name: string; amount: number }>();
  for (const flow of flows) {
    const { id, name } = seriesOf(flow, by);
    const total = totals.get(id) ?? { id, name, amount: 0 };
    total.amount += flow.amount;
    totals.set(id, total);
  }
  const ranked = [...totals.values()].sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
  return ranked.slice(0, MAX_SERIES).map(({ id, name }) => ({ id, name }));
}

function buildSeries(flows: Flow[], by: Breakdown, months: string[]): Series[] {
  const main = rankSeries(flows, by);
  const known = new Set(main.map((series) => series.id));
  const series = main.map(({ id, name }) => ({
    id,
    name,
    values: sumByMonth(flows.filter((flow) => seriesOf(flow, by).id === id), months),
  }));
  const rest = flows.filter((flow) => !known.has(seriesOf(flow, by).id));
  if (rest.length > 0) series.push({ id: OTHER, name: 'Otros', values: sumByMonth(rest, months) });
  return series;
}

function buildPace(flows: Flow[], today: string, fullMonths: string[]): Pace {
  const days = daysInMonth(today.slice(0, 7));
  const accumulated = (month: string, length: number): number[] => {
    const daily = new Array<number>(length).fill(0);
    for (const flow of flows) {
      if (!flow.date.startsWith(month)) continue;
      // En un mes más corto que el comparado, los últimos días se suman al último.
      const day = Math.min(Number(flow.date.slice(8, 10)), length);
      daily[day - 1]! += flow.amount;
    }
    let total = 0;
    return daily.map((amount) => (total += amount));
  };
  const previous = fullMonths.map((month) => accumulated(month, days));
  return {
    current: accumulated(today.slice(0, 7), Number(today.slice(8, 10))),
    average:
      previous.length === 0
        ? []
        : Array.from({ length: days }, (_, day) =>
            Math.round(previous.map((values) => values[day]!).reduce(add, 0) / previous.length),
          ),
    averageMonths: fullMonths.length,
  };
}

function buildNetWorth(db: DatabaseSync, today: string) {
  const rows = db.prepare(BALANCES_SQL).all(today) as Row[];
  const accounts = new Map<string, { id: string; name: string; changes: Map<string, number> }>();
  let firstMonth: string | null = null;
  for (const row of rows) {
    const id = String(row.id);
    const month = String(row.month);
    if (firstMonth === null || month < firstMonth) firstMonth = month;
    const account = accounts.get(id) ?? { id, name: String(row.name), changes: new Map<string, number>() };
    account.changes.set(month, Number(row.amount));
    accounts.set(id, account);
  }

  const forMonths = (months: string[]): { accounts: Series[]; total: number[] } => {
    const series = [...accounts.values()].map(({ id, name, changes }) => ({
      id,
      name,
      values: months.map((month) => [...changes].reduce((sum, [when, amount]) => (when <= month ? sum + amount : sum), 0)),
    }));
    return {
      accounts: series,
      total: months.map((_, index) => series.reduce((sum, account) => sum + account.values[index]!, 0)),
    };
  };
  return { firstMonth, forMonths };
}

function listGroups(spending: Flow[]): { id: string; name: string }[] {
  const names = new Map(spending.map((flow) => [flow.groupId, flow.groupName]));
  return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

function sumByMonth(flows: Flow[], months: string[]): number[] {
  const totals = new Map(months.map((month) => [month, 0]));
  for (const flow of flows) {
    const month = flow.date.slice(0, 7);
    const total = totals.get(month);
    if (total !== undefined) totals.set(month, total + flow.amount);
  }
  return [...totals.values()];
}

export function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  let [year, month] = first.split('-').map(Number) as [number, number];
  for (;;) {
    const current = `${year}-${String(month).padStart(2, '0')}`;
    if (current > last) return months;
    months.push(current);
    month += 1;
    if (month === 13) [year, month] = [year + 1, 1];
  }
}

function daysInMonth(month: string): number {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

const add = (a: number, b: number): number => a + b;
