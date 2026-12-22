// Cada regla de cálculo, comprobada con números hechos a mano.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildCharts, listDetail, monthsBetween } from '../server/charts.ts';
import type { ChartFilter } from '../server/charts.ts';
import { openReader, openWriter, saveExport } from '../server/db.ts';
import { buildDemoPlan } from '../server/demo.ts';
import type { Plan, Transaction } from '../server/ynab/types.ts';
import { temporaryFolder } from './helpers.ts';

const TODAY = '2026-12-15';
const ALL: ChartFilter = { months: null, groupId: null, by: 'category' };

const account = (id: string, onBudget = true) => ({
  id, name: id, type: 'checking', on_budget: onBudget, closed: false,
  balance: 0, cleared_balance: 0, uncleared_balance: 0, deleted: false,
});
const category = (id: string, group: string, internal = false) => ({
  id, category_group_id: group, name: internal ? 'Inflow: Ready to Assign' : id,
  hidden: false, internal, budgeted: 0, activity: 0, balance: 0, deleted: false,
});
let nextId = 0;
const move = (date: string, amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: `t${nextId++}`, date, amount, cleared: 'cleared', approved: true, account_id: 'banco', deleted: false, ...extra,
});

function withPlan(plan: Partial<Plan>, work: (db: ReturnType<typeof openReader>) => void): void {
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
        { id: 'casa', name: 'Casa', hidden: false, internal: false, deleted: false },
        { id: 'futuro', name: 'Futuro', hidden: false, internal: false, deleted: false },
      ],
      categories: [category('ingresos', 'interno', true), category('comida', 'casa'), category('luz', 'casa'), category('invertir', 'futuro')],
      payees: [
        { id: 'inicial', name: 'Starting Balance', deleted: false },
        { id: 'tienda', name: 'Tienda', deleted: false },
      ],
      ...plan,
    },
  }, true, new Date());
  const reader = openReader(path);
  try {
    work(reader);
  } finally {
    reader.close();
    writer.close();
    folder.remove();
  }
}

const valuesOf = (charts: ReturnType<typeof buildCharts>) =>
  Object.fromEntries(charts.spending.series.map((series) => [series.id, series.values]));

test('ingresos y gastos: transferencias, tarjeta, inversiones, reembolsos y saldos iniciales', () => {
  const transactions = [
    move('2026-12-01', 5000, { payee_id: 'inicial', category_id: 'ingresos' }),
    move('2026-12-01', 2000, { category_id: 'ingresos' }),
    move('2026-12-02', -300, { account_id: 'tarjeta', category_id: 'comida' }),
    move('2026-12-03', 50, { account_id: 'tarjeta', category_id: 'comida' }),
    move('2026-12-04', -250, { transfer_account_id: 'tarjeta' }),
    move('2026-12-04', 250, { account_id: 'tarjeta', transfer_account_id: 'banco' }),
    move('2026-12-05', -400, { transfer_account_id: 'fondo', category_id: 'invertir' }),
    move('2026-12-05', 400, { account_id: 'fondo', transfer_account_id: 'banco' }),
    move('2026-12-06', 90, { account_id: 'fondo' }),
    move('2026-12-07', -11),
    move('2026-12-08', -999, { category_id: 'comida', deleted: true }),
    move('2026-12-20', -777, { category_id: 'comida' }),
  ];
  withPlan({ transactions }, (db) => {
    const charts = buildCharts(db, TODAY, ALL);
    assert.equal(charts.summary.income, 2000);
    assert.equal(charts.summary.spending, 300 - 50 + 400 + 11);
    assert.deepEqual(valuesOf(charts), { comida: [250], invertir: [400], none: [11] });
    assert.deepEqual(charts.netWorth.total, [5000 + 2000 - 300 + 50 + 90 - 11]);
  });
});

test('una transacción dividida cuenta por sus partes', () => {
  const parent = move('2026-12-02', -100, { id: 'dividida', payee_id: 'tienda' });
  const part = (id: string, amount: number, extra = {}) => ({ id, transaction_id: 'dividida', amount, deleted: false, ...extra });
  withPlan({
    transactions: [parent],
    subtransactions: [
      part('s1', -60, { category_id: 'comida' }),
      part('s2', -30, { category_id: 'luz' }),
      part('s3', -10, { transfer_account_id: 'tarjeta' }),
      part('s4', -500, { category_id: 'luz', deleted: true }),
    ],
  }, (db) => {
    assert.deepEqual(valuesOf(buildCharts(db, TODAY, ALL)), { comida: [60], luz: [30] });
    assert.deepEqual(valuesOf(buildCharts(db, TODAY, { ...ALL, by: 'payee' })), { tienda: [90] });
  });
});

test('los meses sin movimientos aparecen con cero y el patrimonio se mantiene', () => {
  withPlan({ transactions: [move('2026-09-10', -100, { category_id: 'comida' }), move('2026-12-02', -30, { category_id: 'comida' })] }, (db) => {
    const charts = buildCharts(db, TODAY, ALL);
    assert.deepEqual(charts.months, ['2026-09', '2026-10', '2026-11', '2026-12']);
    assert.deepEqual(charts.spending.total, [100, 0, 0, 30]);
    assert.deepEqual(charts.netWorth.total, [-100, -100, -100, -130]);
    assert.deepEqual(buildCharts(db, TODAY, { ...ALL, months: 2 }).netWorth.total, [-100, -130]);
  });
});

test('el ritmo compara el acumulado de hoy con el mismo día de los meses anteriores', () => {
  withPlan({
    transactions: [
      move('2026-10-10', -100, { category_id: 'comida' }), move('2026-10-31', -20, { category_id: 'luz' }),
      move('2026-11-15', -300, { category_id: 'comida' }), move('2026-11-30', -40, { category_id: 'comida' }),
      move('2026-12-03', -70, { category_id: 'comida' }),
    ],
  }, (db) => {
    const { pace, summary } = buildCharts(db, TODAY, ALL);
    assert.equal(pace.averageMonths, 2);
    assert.equal(pace.current.length, 15);
    assert.equal(pace.current.at(-1), 70);
    assert.equal(pace.average.length, 31);
    assert.deepEqual([pace.average[8], pace.average[9], pace.average[14], pace.average[30]], [0, 50, 200, 230]);
    assert.equal(summary.typicalSpendingToDate, 200);
    assert.equal(summary.averageSpending, 230);
  });
});

test('las series que no caben van a «Otros», y el detalle suma lo mismo que el gráfico', () => {
  const categories = Array.from({ length: 10 }, (_, n) => category(`c${n}`, 'casa'));
  const transactions = categories.map((item, n) => move('2026-12-02', -(100 - n), { category_id: item.id }));
  withPlan({ categories, transactions }, (db) => {
    const { series } = buildCharts(db, TODAY, ALL).spending;
    assert.equal(series.length, 8);
    assert.deepEqual(series.at(-1), { id: 'other', name: 'Otros', values: [93 + 92 + 91] });
    const detail = listDetail(db, TODAY, { month: '2026-12', groupId: null, by: 'category', seriesId: 'other' });
    assert.deepEqual(detail.map((flow) => flow.amount).sort(), [91, 92, 93]);
  });
});

test('con los datos ficticios todo cuadra entre sí', () => {
  const plan = buildDemoPlan(new Date('2026-12-15T12:00:00Z'));
  withPlan(plan, (db) => {
    const byGroup = buildCharts(db, TODAY, { ...ALL, by: 'group' });
    const byPayee = buildCharts(db, TODAY, { ...ALL, by: 'payee' });
    assert.equal(byGroup.months.length, 24);
    assert.deepEqual(byGroup.spending.total, byPayee.spending.total);
    for (const charts of [byGroup, byPayee]) {
      const stacked = charts.months.map((_, index) => charts.spending.series.reduce((sum, series) => sum + series.values[index]!, 0));
      assert.deepEqual(stacked, charts.spending.total);
    }
    const balance = plan.accounts!.reduce((sum, item) => sum + item.balance, 0);
    assert.equal(byGroup.netWorth.total.at(-1), balance);
    // YNAB da la actividad de cada mes: debe coincidir con el gasto calculado aquí.
    assert.deepEqual(byGroup.spending.total, plan.months!.map((month) => 0 - month.activity));

    const series = byGroup.spending.series[0]!;
    const detail = listDetail(db, TODAY, { month: '2026-11', groupId: null, by: 'group', seriesId: series.id });
    assert.equal(detail.reduce((sum, flow) => sum + flow.amount, 0), series.values[22]);
  });
});

test('la lista de meses cruza el cambio de año', () => {
  assert.deepEqual(monthsBetween('2025-11', '2026-02'), ['2025-11', '2025-12', '2026-01', '2026-02']);
});
