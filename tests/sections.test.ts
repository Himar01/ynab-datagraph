// Cálculos de las etapas 2.2 a 2.4, con números hechos a mano.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ROOT, asideGroups, biggestChanges, breakdown, classesOf, compareMonths, dailySpending, groupFlows, moneyPath, monthFlow,
  monthSummary, movements, planOf, rowsBy, savingsRate, searchFlows, sortFlows, spendingIn, sum, usedShare,
} from '../client/calc.ts';
import type { Model } from '../client/calc.ts';
import { buildDemoPlan } from '../server/demo.ts';
import { MONTH, TODAY, move, withPlan } from './helpers-plan.ts';

const comida = { category_id: 'comida' };
const luz = { category_id: 'luz' };
const invertir = { category_id: 'invertir' };
const ingreso = { category_id: 'ingresos' };
const ASIDE = { aside: ['futuro'], classNames: { A: 'Necesario' } };

test('RES-5: una categoría con media de 100 y 160 este mes sube 60', () => {
  const months = ['06', '07', '08', '09', '10', '11'].map((month) => move(`2026-${month}-05`, -100, comida));
  const transactions = [
    ...months, move('2026-11-20', -999, comida), move('2026-12-02', -160, comida),
    move('2025-12-28', -40, luz), move('2026-12-03', -50, luz),
  ];
  withPlan({ transactions }, (model) => {
    const changes = biggestChanges(model, model.flows, MONTH, 5);
    // Lo del 20 de noviembre no cuenta: hoy es día 15. De la luz se indica lo que hubo hace un año.
    assert.deepEqual(changes.map(({ id, now, before, change, lastYear }) => [id, now, before, change, lastYear]), [
      ['comida', 160, 100, 60, 0], ['luz', 50, 0, 50, 40],
    ]);
  });
});

test('GAS-3: con el mes a medias se comparan los mismos días', () => {
  const transactions = [
    move('2025-12-01', -10, luz), move('2026-11-10', -100, comida), move('2026-11-16', -500, comida), move('2026-11-01', -30, luz),
    move('2026-12-10', -120, comida),
  ];
  withPlan({ transactions }, (model) => {
    const rows = (month: string, other: string) =>
      compareMonths(model, model.flows, ROOT, 'category', month, other)?.map((row) => [row.id, row.before, row.now, row.change]) ?? null;
    assert.deepEqual(rows(MONTH, '2026-11'), [['comida', 100, 120, 20], ['luz', 30, 0, -30]]);
    assert.deepEqual(rows(MONTH, '2025-12'), [['comida', 0, 120, 120], ['luz', 10, 0, -10]]);
    assert.deepEqual(rows('2026-11', '2026-10'), [['comida', 0, 600, 600], ['luz', 0, 30, 30]]);
    assert.equal(rows('2026-11', '2025-11'), null);
  });
});

test('GAS-4: el gasto de cada día suma el del mes', () => {
  withPlan({ transactions: [move('2026-12-01', -5, comida), move('2026-12-01', -7, luz), move('2026-12-15', 3, comida)] }, (model) => {
    const days = dailySpending(model.flows, ROOT, MONTH);
    assert.equal(days.length, 31);
    assert.deepEqual([days[0], days[1], days[14], sum(days)], [12, 0, -3, 9]);
  });
});

test('GAS-5: excedida es la que tiene el disponible en negativo', () => {
  const category = (id: string, budgeted: number, activity: number, balance: number) => ({
    id, category_group_id: 'casa', name: id, hidden: false, internal: false, budgeted, activity, balance, deleted: false,
  });
  const month = {
    month: '2026-12-01', income: 0, budgeted: 0, activity: 0, to_be_budgeted: 0, age_of_money: 41, deleted: false,
    // La luz gasta más de lo asignado, pero tenía dinero de otros meses.
    categories: [category('comida', 100, -130, -30), category('luz', 10, -40, 50), category('invertir', 0, 0, 0)],
  };
  withPlan({ months: [month] }, (model) => {
    const { over, within } = planOf(model, MONTH, []);
    assert.deepEqual(over.map((row) => [row.categoryId, row.assigned, row.spent, row.available]), [['comida', 100, 130, -30]]);
    assert.deepEqual(within.map((row) => row.categoryId), ['luz']);
    assert.equal(usedShare(within[0]!), 40 / 90);
    assert.equal(planOf(model, MONTH, ['casa']).over.length, 0);
    assert.deepEqual(model.ageOfMoney, { '2026-12': 41 });
  });
});

test('AJU-1: lo que va aparte no es gasto, pero se puede ver', () => {
  const transactions = [
    move('2026-11-01', -100, invertir), move('2026-12-01', 1000, ingreso), move('2026-12-02', -300, comida),
    move('2026-12-03', -200, invertir), move('2026-12-04', 50, invertir),
  ];
  withPlan({ transactions }, (model) => assert.equal(monthSummary(model, model.flows, MONTH).spending, 450));
  withPlan({ transactions }, (model) => {
    assert.equal(monthSummary(model, model.flows, MONTH).spending, 300);
    assert.deepEqual(asideGroups(model, model.flows, [MONTH]), [{ id: 'futuro', name: 'Futuro', total: 150, ever: 250 }]);
    const flow = monthFlow(model.flows, [MONTH]);
    assert.deepEqual([flow.income, flow.spending, flow.aside, flow.net], [[1000], [300], [150], [700]]);
    assert.equal(movements(model.flows, ROOT, '', [MONTH]).total, 1000 - 300 - 150);
    assert.equal(movements(model.flows, ROOT, 'out', [MONTH]).total, -300);
    assert.equal(sum(spendingIn(model.flows, { ...ROOT, group: 'futuro' }).map((item) => item.amount)), 250);
    assert.equal(breakdown(model, model.flows, ROOT, 'category', [MONTH], 0).series.length, 1);
  }, ASIDE);
});

test('AJU-2: las clases salen de la letra del grupo y pueden tener nombre', () => {
  const transactions = [move('2026-12-02', -300, comida), move('2026-12-03', -200, invertir), move('2026-12-03', -1)];
  withPlan({ transactions }, (model) => {
    assert.deepEqual(classesOf(model), ['A', 'C', 'none']);
    const { series } = breakdown(model, model.flows, ROOT, 'class', [MONTH], 0);
    assert.deepEqual(series.map((item) => [item.name, item.total]), [['Necesario', 300], ['Clase C', 200], ['Sin clase', 1]]);
    assert.equal(sum(spendingIn(model.flows, { ...ROOT, klass: 'C' }).map((item) => item.amount)), 200);
  }, { aside: [], classNames: { A: 'Necesario' } });
  withPlan({ transactions }, (model) => assert.deepEqual(classesOf(model), []), ASIDE);
});

test('FLU-3: los dos lados del recorrido suman lo mismo, también con devoluciones o sin ingresos', () => {
  const cases: [ReturnType<typeof move>[], [string, number][], [string, number][]][] = [
    [[move('2026-12-01', 1000, ingreso), move('2026-12-02', -300, comida), move('2026-12-03', 40, invertir)],
      [['income', 1000], ['returned', 40]], [['casa', 300], ['left', 740]]],
    [[move('2026-12-01', 100, ingreso), move('2026-12-02', -300, comida)], [['income', 100], ['before', 200]], [['casa', 300]]],
    [[move('2026-12-02', -300, comida)], [['before', 300]], [['casa', 300]]],
    [[move('2026-12-01', -20, ingreso), move('2026-12-02', -300, comida)], [['before', 320]], [['casa', 300], ['income', 20]]],
    [[], [], []],
  ];
  for (const [transactions, from, to] of cases) {
    withPlan({ transactions }, (model) => {
      const path = moneyPath(model, model.flows, [MONTH]);
      assert.deepEqual(path.from.map((item) => [item.id, item.amount]), from);
      assert.deepEqual(path.to.map((item) => [item.id, item.amount]), to);
      assert.equal(sum(path.from.map((item) => item.amount)), path.total);
    });
  }
});

test('FLU-2: sin ingresos no hay tasa de ahorro', () => {
  assert.equal(savingsRate(1000, 750), 0.25);
  assert.equal(savingsRate(1000, 1500), -0.5);
  assert.equal(savingsRate(0, 100), null);
});

test('MOV-1 a MOV-3: buscar, ordenar y agrupar conservan la suma', () => {
  const transactions = [
    move('2026-11-01', -10, { ...comida, payee_id: 'tienda' }), move('2026-12-01', -30, { ...luz, memo: 'Factura de otoño' }),
    move('2026-12-05', 100, ingreso), move('2026-12-06', -20, { ...comida, account_id: 'tarjeta' }),
  ];
  withPlan({ transactions }, (model) => {
    const { list, total } = movements(model.flows, ROOT, '', model.months);
    const found = (query: string) => searchFlows(list, query).map((flow) => flow.amount);
    assert.deepEqual(found('cafe nandu'), [10]);
    assert.deepEqual(found('OTONO luz'), [30]);
    assert.deepEqual(found('tarjeta'), [20]);
    assert.deepEqual(found('ingreso'), [100]);
    assert.deepEqual(found('luz tarjeta'), []);
    assert.equal(found('  ').length, 4);
    assert.deepEqual(sortFlows(list, 'amount', false).map((flow) => flow.amount), [30, 20, 10, 100]);
    assert.deepEqual(sortFlows(list, 'category', false).map((flow) => flow.date), ['2026-12-06', '2026-11-01', '2026-12-05', '2026-12-01']);
    for (const by of ['month', 'category', 'payee', 'account'] as const) assert.equal(sum(groupFlows(list, by).map((group) => group.total)), total);
    assert.deepEqual(groupFlows(list, 'month').map((group) => [group.id, group.total]), [['2026-12', 50], ['2026-11', -10]]);
  });
});

test('RES-6: los pagos programados salen con su importe y sin transferencias propias', () => {
  const payment = (id: string, amount: number, extra = {}) => ({
    id, date_first: '2026-12-20', date_next: '2026-12-20', frequency: 'everyOtherWeek', amount, account_id: 'banco', deleted: false, ...extra,
  });
  const scheduled_transactions = [
    payment('a', -50, luz), payment('b', -9, { transfer_account_id: 'tarjeta' }), payment('c', -70, { transfer_account_id: 'fondo', ...invertir }),
  ];
  withPlan({ scheduled_transactions }, (model) => {
    assert.deepEqual(model.upcoming.map((item) => [item.date, item.category, item.amount]), [
      ['2026-12-20', 'invertir', -70], ['2026-12-20', 'luz', -50], ['2027-01-03', 'invertir', -70], ['2027-01-03', 'luz', -50],
    ]);
  });
});

test('CAL-7: todas las secciones dan el mismo gasto con cualquier filtro y con grupos aparte', () => {
  const plan = buildDemoPlan(new Date(`${TODAY}T00:00:00Z`));
  const check = (model: Model): void => {
    for (const flows of [model.flows, model.flows.filter((flow) => flow.accountName !== 'Cuenta corriente')]) {
      for (const month of model.months) {
        const spending = monthSummary(model, flows, month).spending;
        for (const by of ['class', 'group', 'category', 'payee'] as const) {
          for (const size of [2, 7, 20]) {
            let total = 0;
            for (let page = 0; ; page++) {
              const { series } = breakdown(model, flows, ROOT, by, [month], page, size);
              total += sum(series.filter((item) => item.id !== 'other').map((item) => item.total));
              if (!series.some((item) => item.id === 'other')) break;
            }
            assert.equal(total, spending, `${by} ${month} ${size}`);
          }
        }
        const flow = monthFlow(flows, [month]);
        const path = moneyPath(model, flows, [month]);
        const table = rowsBy(spendingIn(flows, ROOT), [month], (item) => [item.groupId, item.groupId]);
        assert.equal(flow.spending[0], spending);
        assert.equal(sum(dailySpending(flows, ROOT, month)), spending);
        assert.equal(sum(table.map((row) => row.values[0]!)), spending);
        assert.equal(movements(flows, ROOT, 'out', [month]).total, 0 - spending);
        assert.equal(movements(flows, ROOT, '', [month]).total, flow.net[0]! - flow.aside[0]!);
        assert.equal(sum(path.from.map((item) => item.amount)), path.total);
      }
    }
  };
  withPlan(plan, check);
  withPlan(plan, check, { aside: [plan.category_groups!.at(-1)!.id], classNames: {} });
});
