// Cada regla de cálculo, comprobada con números hechos a mano.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  OTHER, ROOT, applyFilters, breakdown, inPeriod, monthSummary, movements, netWorth, shareOf, spendingIn, sumBySlot, toggleCategory, toggleGroup,
  totals, withShortNames,
} from '../client/calc.ts';
import type { By, Model } from '../client/calc.ts';
import { lastDay, wholeMonths } from '../client/period.ts';
import { buildDemoPlan } from '../server/demo.ts';
import { MONTH, category, move, withPlan } from './helpers-plan.ts';

const seriesOf = (model: Model, by: By, path = ROOT, page = 0, flows = model.flows) =>
  breakdown(model, flows, path, by, model.months, page).series;
const valuesOf = (model: Model, by: By) =>
  Object.fromEntries(seriesOf(model, by).map((series) => [series.id, series.values]));
const netWorthOf = (model: Model, days = model.months.map(lastDay), excluded: string[] = []) =>
  totals(netWorth(model, days, excluded), days.length);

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
  withPlan({ transactions }, (model) => {
    const month = monthSummary(model, model.flows, MONTH);
    assert.equal(month.income, 2000);
    assert.equal(month.spending, 300 - 50 + 400 + 11);
    assert.deepEqual(valuesOf(model, 'category'), { comida: [250], invertir: [400], none: [11] });
    assert.deepEqual(netWorthOf(model), [5000 + 2000 - 300 + 50 + 90 - 11]);
    assert.deepEqual(netWorthOf(model, [lastDay(MONTH)], ['fondo']), [5000 + 2000 - 300 + 50 - 400 - 11]);
  });
});

test('lo que YNAB marca como «Uncategorized» cuenta como sin categoría', () => {
  const uncategorized = { ...category('sin', 'interno', true), name: 'Uncategorized' };
  withPlan({ categories: [uncategorized], transactions: [move('2026-12-02', -70, { category_id: 'sin' }), move('2026-12-03', -5)] }, (model) => {
    assert.deepEqual(valuesOf(model, 'group'), { none: [75] });
    assert.deepEqual(model.groups.map((group) => group.name), ['Sin categoría']);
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
  }, (model) => {
    assert.deepEqual(valuesOf(model, 'category'), { comida: [60], luz: [30] });
    assert.deepEqual(valuesOf(model, 'payee'), { tienda: [90] });
  });
});

test('los meses sin movimientos aparecen con cero y el patrimonio se mantiene', () => {
  withPlan({ transactions: [move('2026-09-10', -100, { category_id: 'comida' }), move('2026-12-02', -30, { category_id: 'comida' })] }, (model) => {
    assert.deepEqual(model.months, ['2026-09', '2026-10', '2026-11', '2026-12']);
    assert.deepEqual(valuesOf(model, 'category'), { comida: [100, 0, 0, 30] });
    assert.deepEqual(netWorthOf(model), [-100, -100, -100, -130]);
    // También se puede pedir día a día.
    assert.deepEqual(netWorthOf(model, ['2026-09-09', '2026-09-10', '2026-12-01', '2026-12-02']), [0, -100, -100, -130]);
  });
});

const PACE = [
  move('2026-10-10', -100, { category_id: 'comida' }), move('2026-10-31', -20, { category_id: 'luz' }),
  move('2026-11-15', -300, { category_id: 'comida' }), move('2026-11-30', -40, { category_id: 'comida' }),
  move('2026-12-03', -70, { category_id: 'comida' }),
];

test('RES-2: el ritmo compara el acumulado de hoy con el mismo día de los meses anteriores', () => {
  withPlan({ transactions: PACE }, (model) => {
    const { pace, typicalSpending, averageSpending } = monthSummary(model, model.flows, MONTH);
    assert.equal(pace.averageMonths, 2);
    assert.equal(pace.current.length, 15);
    assert.equal(pace.current.at(-1), 70);
    assert.equal(pace.average.length, 31);
    assert.deepEqual([pace.average[8], pace.average[9], pace.average[14], pace.average[30]], [0, 50, 200, 230]);
    assert.equal(typicalSpending, 200);
    assert.equal(averageSpending, 230);
  });
});

test('RES-2: un mes pasado se muestra entero y solo se compara con los anteriores a él', () => {
  withPlan({ transactions: PACE }, (model) => {
    const november = monthSummary(model, model.flows, '2026-11');
    assert.equal(november.pace.current.length, 30);
    assert.equal(november.spending, 340);
    assert.equal(november.pace.averageMonths, 1);
    assert.equal(november.typicalSpending, 120);
    assert.equal(monthSummary(model, model.flows, '2026-10').typicalSpending, null);
  });
});

test('INT-10: lo que no cabe va a «Otros», que se puede abrir. Al filtrar, un color libre pasa al siguiente y los demás no cambian', () => {
  const categories = Array.from({ length: 10 }, (_, n) => category(`c${n}`, 'casa'));
  const transactions = categories.map((item, n) => move('2026-12-02', -(100 - n), { category_id: item.id }));
  withPlan({ categories, transactions }, (model) => {
    const series = seriesOf(model, 'category');
    assert.equal(series.length, 8);
    assert.deepEqual(series.at(-1), { id: OTHER, name: 'Otros', color: null, values: [93 + 92 + 91], total: 276 });
    const opened = seriesOf(model, 'category', ROOT, 1);
    assert.deepEqual(opened.map((item) => [item.id, item.color, item.total]), [['c7', 0, 93], ['c8', 1, 92], ['c9', 2, 91]]);

    const filtered = applyFilters(model.flows, { accounts: [], categories: ['c0', 'c8'] });
    const after = seriesOf(model, 'category', ROOT, 0, filtered);
    assert.deepEqual(after.map((item) => [item.id, item.color]), [
      ['c1', 1], ['c2', 2], ['c3', 3], ['c4', 4], ['c5', 5], ['c6', 6], ['c7', 0], [OTHER, null],
    ]);
    assert.equal(after.at(-1)!.total, 91);
    assert.equal(breakdown(model, filtered, ROOT, 'category', model.months, 0).empty, 2);
  });
});

test('INT-10: «Otros» es solo lo que queda tras los siete mayores de las fechas elegidas', () => {
  const categories = Array.from({ length: 10 }, (_, n) => category(`c${n}`, 'casa'));
  // En diciembre gastan sobre todo los que menos pesan en el histórico, y a c2 le devuelven dinero.
  const transactions = [
    ...categories.map((item, n) => move('2026-11-02', -(1000 - n * 50), { category_id: item.id })),
    ...categories.map((item, n) => move('2026-12-02', n === 2 ? 30 : -(n + 1), { category_id: item.id })),
  ];
  withPlan({ categories, transactions }, (model) => {
    const { series } = breakdown(model, model.flows, ROOT, 'category', [MONTH], 0);
    assert.deepEqual(series.map((item) => [item.id, item.color, item.total]), [
      ['c9', 2, 10], ['c8', 1, 9], ['c7', 0, 8], ['c6', 6, 7], ['c5', 5, 6], ['c4', 4, 5], ['c3', 3, 4],
      // Va por su cuenta: dentro de «Otros» lo dejaría en negativo.
      ['c2', null, -30],
      [OTHER, null, 2 + 1],
    ]);
    assert.deepEqual(breakdown(model, model.flows, ROOT, 'category', [MONTH], 1).series.map((item) => item.id), ['c1', 'c0']);
  });
});

test('INT-3: cada nivel suma lo mismo que el elemento del que viene', () => {
  withPlan(buildDemoPlan(new Date('2026-12-15T12:00:00Z')), (model) => {
    for (const group of seriesOf(model, 'group')) {
      const inGroup = { ...ROOT, group: group.id };
      const inside = seriesOf(model, 'category', inGroup);
      assert.deepEqual(totals(inside, model.months.length), group.values);
      for (const item of inside) {
        const path = { ...inGroup, category: item.id };
        assert.deepEqual(totals(seriesOf(model, 'payee', path), model.months.length), item.values);
        assert.equal(movements(model.flows, path, '').total, 0 - item.total);
      }
    }
  });
});

test('INT-6: el filtro ofrece también las categorías sin movimientos, salvo las ocultas en YNAB', () => {
  const plan = {
    categories: [
      category('ingresos', 'interno', true), category('comida', 'casa'), category('luz', 'casa'), category('viaje', 'futuro'),
      { ...category('vieja', 'casa'), hidden: true }, { ...category('oculta', 'casa'), hidden: true },
    ],
    transactions: [move('2026-12-01', 900, { category_id: 'ingresos' }), move('2026-12-02', -5, { category_id: 'comida' }), move('2026-12-02', -5, { category_id: 'vieja' })],
  };
  withPlan(plan, (model) => {
    assert.deepEqual(model.categories.map((item) => item.id), ['comida', 'vieja']);
    assert.deepEqual(model.groups.map((group) => group.id), ['casa']);
    assert.deepEqual(model.filterable.categories.map((item) => item.id), ['comida', 'luz', 'viaje', 'vieja']);
    assert.deepEqual(model.filterable.groups.map((group) => group.id), ['casa', 'futuro']);
  });
});

test('INT-6: los filtros de cuentas y categorías', () => {
  const transactions = [
    move('2026-12-01', 2000, { category_id: 'ingresos' }),
    move('2026-12-02', -300, { account_id: 'tarjeta', category_id: 'comida' }),
    move('2026-12-03', -40, { category_id: 'luz' }),
    move('2026-12-04', -5, { category_id: 'invertir' }),
  ];
  withPlan({ transactions }, (model) => {
    const result = (accounts: string[], excluded: string[]) => {
      const { income, spending } = monthSummary(model, applyFilters(model.flows, { accounts, categories: excluded }), MONTH);
      return [income, spending];
    };
    assert.deepEqual(result([], []), [2000, 345]);
    assert.deepEqual(result(['tarjeta'], []), [2000, 45]);
    assert.deepEqual(result(['banco'], []), [0, 300]);
    assert.deepEqual(result([], ['casa']), [2000, 5]);
    assert.deepEqual(result([], ['comida', 'futuro']), [2000, 40]);

    const all = model.categories;
    const food = all.find((item) => item.id === 'comida')!;
    assert.deepEqual(toggleGroup([], 'casa', all), ['casa']);
    assert.deepEqual(toggleGroup(['casa'], 'casa', all), []);
    assert.deepEqual(toggleGroup(['comida'], 'casa', all), ['casa']);
    assert.deepEqual(toggleGroup(['comida', 'luz', 'futuro'], 'casa', all), ['futuro']);
    assert.deepEqual(toggleCategory(['casa'], food, all), ['luz']);
    assert.deepEqual(toggleCategory(['comida'], food, all), []);
  });
});

test('INT-1: los porcentajes suman 100 aunque haya un reembolso', () => {
  const amounts = [60, 40, -20];
  assert.deepEqual(amounts.map((amount) => shareOf(amount, amounts)), [0.6, 0.4, null]);
});

test('INT-11: nombres cortos, salvo que dos coincidan', () => {
  const short = (...names: string[]) => withShortNames(names.map((name) => ({ id: name, name }))).map((group) => group.short);
  assert.deepEqual(
    short('I - Pagos Mensuales', 'C - Gastos recurrentes - Suscripciones', 'Casa', 'Auto-escuela'),
    ['Pagos Mensuales', 'Suscripciones', 'Casa', 'Auto-escuela'],
  );
  assert.deepEqual(short('A - Ahorros', 'B - Ahorros'), ['A - Ahorros', 'B - Ahorros']);
});

test('CAL-7: con los datos ficticios todo cuadra entre sí', () => {
  const plan = buildDemoPlan(new Date('2026-12-15T12:00:00Z'));
  withPlan(plan, (model) => {
    assert.equal(model.months.length, 24);
    const total = sumBySlot(spendingIn(model.flows, ROOT), model.months);
    for (const by of ['group', 'category', 'payee'] as const) {
      assert.deepEqual(totals(seriesOf(model, by), model.months.length), total, by);
    }
    // YNAB da la actividad de cada mes: debe coincidir con el gasto calculado aquí.
    assert.deepEqual(total, plan.months!.map((month) => 0 - month.activity));
    assert.equal(netWorthOf(model).at(-1), plan.accounts!.reduce((sum, item) => sum + item.balance, 0));

    const excluded = { accounts: [model.accounts[0]!.id], categories: [model.groups[0]!.id, model.categories.at(-1)!.id] };
    for (const flows of [model.flows, applyFilters(model.flows, excluded)]) {
      model.months.forEach((month, index) => {
        const { spending, income } = monthSummary(model, flows, month);
        assert.equal(spending, totals(seriesOf(model, 'group', ROOT, 0, flows), model.months.length)[index]);
        const inside = inPeriod(flows, wholeMonths(month));
        assert.equal(movements(inside, ROOT, 'out').total, 0 - spending);
        assert.equal(movements(inside, ROOT, '').total, income - spending);
      });
    }
  });
});

test('CAL-10: el desglose va de mayor a menor en las fechas elegidas, con «Otros» al final, y los colores no cambian', () => {
  const categories = Array.from({ length: 9 }, (_, n) => category(`c${n}`, 'casa'));
  const transactions = [
    ...categories.map((item, n) => move('2026-11-02', -(100 - n), { category_id: item.id })),
    move('2026-12-02', -5, { category_id: 'c0' }), move('2026-12-02', -50, { category_id: 'c3' }), move('2026-12-02', -99, { category_id: 'c8' }),
  ];
  withPlan({ categories, transactions }, (model) => {
    const { series } = breakdown(model, model.flows, ROOT, 'category', [MONTH], 0);
    assert.deepEqual(series.map((item) => [item.id, item.total]), [['c8', 99], ['c3', 50], ['c0', 5]]);
    const all = seriesOf(model, 'category');
    assert.deepEqual([all[0]!.id, all.at(-1)!.id], ['c8', OTHER]);
    assert.equal(all.find((item) => item.id === 'c0')!.color, series.find((item) => item.id === 'c0')!.color);
  });
});
