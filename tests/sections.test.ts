// Cálculos de las etapas 2.2 a 2.4, con números hechos a mano.

import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ROOT, asideGroups, biggestChanges, breakdown, byClass, byClassAmount, classesOf, comparePeriods, dailySpending, editedFields, groupFlows,
  inPeriod, moneyPath, monthFlow, monthSummary, movements, planOf, rowsBy, savingsRate, searchFlows, sortFlows, spendingIn, sum, usedShare,
  withClass,
} from '../client/calc.ts';
import type { Model } from '../client/calc.ts';
import { placeBars } from '../client/path.ts';
import type { Bar } from '../client/path.ts';
import { comparison, readPeriod, slotsOf, wholeMonths } from '../client/period.ts';
import { buildDemoPlan } from '../server/demo.ts';
import { MONTH, TODAY, category, move, withPlan } from './helpers-plan.ts';

const comida = { category_id: 'comida' };
const luz = { category_id: 'luz' };
const invertir = { category_id: 'invertir' };
const ingreso = { category_id: 'ingresos' };
const ASIDE = { aside: ['futuro'], classNames: { A: 'Necesario' }, follow: [] };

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
    const rows = (first: string, last: string, kind: '' | 'year' = '') => {
      const compared = comparison(wholeMonths(first, last), kind, model.span, model.today);
      return compared && comparePeriods(model, model.flows, ROOT, 'category', compared.now, compared.before).map((row) => [row.id, row.before, row.now, row.change]);
    };
    assert.deepEqual(rows(MONTH, MONTH), [['comida', 100, 120, 20], ['luz', 30, 0, -30]]);
    assert.deepEqual(rows(MONTH, MONTH, 'year'), [['comida', 0, 120, 120], ['luz', 10, 0, -10]]);
    assert.deepEqual(rows('2026-11', '2026-11'), [['comida', 0, 600, 600], ['luz', 0, 30, 30]]);
    assert.equal(rows('2026-11', '2026-11', 'year'), null);
    // Dos meses con los dos anteriores: noviembre y diciembre hasta el día 15, con septiembre y octubre hasta el 15.
    assert.deepEqual(rows('2026-11', MONTH), [['comida', 0, 720, 720], ['luz', 0, 30, 30]]);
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
    categories: [category('comida', 100, -130, -30), category('luz', 10, -40, 50), category('invertir', 90, -60, 900), category('nada', 0, 0, 0)],
  };
  const categories = ['comida', 'luz', 'invertir', 'nada'].map((id) => category(id, 0, 0, 0));
  withPlan({ categories, months: [month] }, (model) => {
    const { over, within } = planOf(model, MONTH, []);
    assert.deepEqual(over.map((row) => [row.categoryId, row.assigned, row.spent, row.available]), [['comida', 100, 130, -30]]);
    // De mayor a menor gasto (CAL-10), y sin las que están a cero.
    assert.deepEqual(within.map((row) => row.categoryId), ['invertir', 'luz']);
    assert.equal(usedShare(within[1]!), 40 / 90);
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
    assert.deepEqual(asideGroups(model, model.flows, wholeMonths(MONTH)), [{ id: 'futuro', name: 'Futuro', total: 150, ever: 250 }]);
    const flow = monthFlow(model.flows, [MONTH]);
    assert.deepEqual([flow.income, flow.spending, flow.aside, flow.net], [[1000], [300], [150], [700]]);
    const inside = inPeriod(model.flows, wholeMonths(MONTH));
    assert.equal(movements(inside, ROOT, '').total, 1000 - 300 - 150);
    assert.equal(movements(inside, ROOT, 'out').total, -300);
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
  }, { aside: [], classNames: { A: 'Necesario' }, follow: [] });
  withPlan({ transactions }, (model) => assert.deepEqual(classesOf(model), []), ASIDE);
});

test('AJU-2: los grupos se reparten por clase, con «Sin clase» al final, y sin título si no hay ninguna', () => {
  const transactions = [move('2026-12-02', -300, comida), move('2026-12-03', -1)];
  const partsOf = (model: Model) =>
    byClass(model, model.filterable.groups, (group) => group.id).map((part) => [part.name, part.items.map((group) => group.id)]);
  withPlan({ transactions }, (model) => {
    assert.deepEqual(partsOf(model), [['Necesario', ['casa']], ['Clase C', ['futuro']], ['Sin clase', ['none']]]);
  }, ASIDE);
  const plain = [{ id: 'interno', name: 'Internal', hidden: false, internal: true, deleted: false }, { id: 'casa', name: 'Casa', hidden: false, internal: false, deleted: false }];
  withPlan({ category_groups: plain, categories: [category('ingresos', 'interno', true), category('comida', 'casa')], transactions }, (model) => {
    assert.deepEqual(partsOf(model), [['', ['casa', 'none']]]);
  });
});

test('AJU-2 y CAL-10: las clases van de mayor a menor, con sus grupos dentro también, y «Otros» al final', () => {
  const groups = [['interno', 'Internal'], ['a1', 'A - Uno'], ['a2', 'A - Dos'], ['c1', 'C - Tres'], ['suelto', 'Cuatro']]
    .map(([id, name]) => ({ id: id!, name: name!, hidden: false, internal: id === 'interno', deleted: false }));
  const categories = groups.map(({ id, internal }) => category(`en-${id}`, id, internal));
  const spend = (group: string, amount: number) => move('2026-12-02', -amount, { category_id: `en-${group}` });
  withPlan({ category_groups: groups, categories, transactions: [spend('a1', 40), spend('a2', 50), spend('c1', 70), spend('suelto', 10)] }, (model) => {
    const { series } = breakdown(model, model.flows, ROOT, 'group', [MONTH], 0);
    const others = { id: 'other', name: 'Otros', color: null, values: [999], total: 999 };
    // Uno a uno, el que más gasta es c1, pero la clase A suma más.
    assert.deepEqual(withClass(model, [...series, others], (item) => item.total).map((item) => [item.id, item.klass]), [
      ['a2', 'Clase A'], ['a1', 'Clase A'], ['c1', 'Clase C'], ['suelto', 'Sin clase'], ['other', 'El resto'],
    ]);
    const path = moneyPath(model, model.flows);
    assert.deepEqual(path.to.map((item) => [item.id, item.classId]), [['a2', 'A'], ['a1', 'A'], ['c1', 'C'], ['suelto', undefined]]);
    assert.deepEqual(path.classes, [{ id: 'A', name: 'Clase A', amount: 90 }, { id: 'C', name: 'Clase C', amount: 70 }]);
    // Con solo una parte de las filas, el orden lo decide lo que suma cada clase entera.
    const [top] = series;
    assert.equal(top!.id, 'c1');
    assert.deepEqual(byClassAmount(model, [top!, series[1]!], (item) => item.total, series).map((part) => part.id), ['A', 'C']);
  });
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
      const path = moneyPath(model, model.flows);
      assert.deepEqual(path.from.map((item) => [item.id, item.amount]), from);
      assert.deepEqual(path.to.map((item) => [item.id, item.amount]), to);
      assert.equal(sum(path.from.map((item) => item.amount)), path.total);
    });
  }
});

test('FLU-3: lo que va aparte no pasa por su clase, y sin clases no hay ese paso', () => {
  const transactions = [move('2026-12-01', 1000, ingreso), move('2026-12-02', -300, comida), move('2026-12-03', -200, invertir)];
  const stepsOf = (model: Model) => {
    const { classes, to } = moneyPath(model, model.flows);
    return [classes.map((item) => [item.id, item.amount]), to.map((item) => [item.id, item.klass, item.classId])];
  };
  withPlan({ transactions }, (model) => {
    assert.deepEqual(stepsOf(model), [[['A', 300]], [['casa', 'Necesario', 'A'], ['futuro', 'Clase C', undefined], ['left', undefined, undefined]]]);
  }, ASIDE);
  const plain = [{ id: 'interno', name: 'Internal', hidden: false, internal: true, deleted: false }, { id: 'casa', name: 'Casa', hidden: false, internal: false, deleted: false }];
  withPlan({ category_groups: plain, categories: [category('ingresos', 'interno', true), category('comida', 'casa')], transactions: transactions.slice(0, 2) }, (model) => {
    assert.deepEqual(stepsOf(model), [[], [['casa', '', undefined], ['left', undefined, undefined]]]);
  });
});

test('FLU-3: las barras del recorrido caben, guardan la proporción y no se pisan', () => {
  const bar = (amount: number, part: string, label = 32): Bar => ({ amount, part, label });
  const columns: [Bar[], number][] = [
    [[bar(11125, 'A'), bar(1100, 'A'), bar(6433, 'B'), bar(2194, 'B'), bar(6509, 'left')], 344],
    // Muchos muy pequeños junto a uno enorme, y textos de varias líneas.
    [[bar(90000, 'A'), ...Array.from({ length: 8 }, (_, index) => bar(1, index < 4 ? 'A' : 'B', 64))], 800],
    [[bar(5, 'A')], 300],
  ];
  for (const [bars, height] of columns) {
    const { scale, tops: [tops, whole] } = placeBars([bars, [bar(sum(bars.map((item) => item.amount)), 'all')]], height);
    assert.ok(scale > 0);
    const ends = bars.map((item, index) => {
      const middle = tops![index]! + (item.amount * scale) / 2;
      const half = Math.max(item.amount * scale, item.label) / 2;
      return [middle - half, middle + half];
    });
    assert.ok(ends[0]![0]! >= -0.01 && ends.at(-1)![1]! <= height + 0.01);
    for (let index = 1; index < ends.length; index++) assert.ok(ends[index]![0]! - ends[index - 1]![1]! >= 5.99);
    // La columna de la izquierda, que es una sola barra, va centrada.
    assert.ok(Math.abs(whole![0]! * 2 + sum(bars.map((item) => item.amount)) * scale - height) < 0.01);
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
    const { list, total } = movements(model.flows, ROOT, '');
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

test('CAL-7: todas las secciones dan el mismo gasto con cualquier filtro, fechas y grupos aparte', () => {
  const plan = buildDemoPlan(new Date(`${TODAY}T00:00:00Z`));
  const check = (model: Model): void => {
    const days = ['2026-08-03.2026-08-17', '2026-08-28.2026-11-05', '2026-12-10.2026-12-15'].map((text) => readPeriod(text)!);
    for (const all of [model.flows, model.flows.filter((flow) => flow.accountName !== 'Cuenta corriente')]) {
      for (const period of [...model.months.map((month) => wholeMonths(month)), ...days, model.span]) {
        const flows = inPeriod(all, period);
        const slots = slotsOf(period).map((slot) => slot.id);
        // La suma directa, sin ninguna de las funciones que se comprueban.
        const spending = sum(all.filter((flow) => flow.date >= period.from && flow.date <= period.to && !flow.isIncome && !flow.isAside).map((flow) => flow.amount));
        const name = `${period.from} ${period.to}`;
        for (const by of ['class', 'group', 'category', 'payee'] as const) {
          for (const size of [2, 7, 20]) {
            let total = 0;
            for (let page = 0; ; page++) {
              const { series } = breakdown(model, flows, ROOT, by, slots, page, size);
              total += sum(series.filter((item) => item.id !== 'other').map((item) => item.total));
              if (!series.some((item) => item.id === 'other')) break;
            }
            assert.equal(total, spending, `${by} ${name} ${size}`);
          }
        }
        const flow = monthFlow(flows, slots);
        const path = moneyPath(model, flows);
        const table = rowsBy(spendingIn(flows, ROOT), slots, (item) => [item.groupId, item.groupId]);
        assert.equal(sum(flow.spending), spending, name);
        assert.equal(sum(table.flatMap((row) => row.values)), spending, name);
        assert.equal(movements(flows, ROOT, 'out').total, 0 - spending, name);
        assert.equal(movements(flows, ROOT, '').total, sum(flow.net) - sum(flow.aside), name);
        assert.equal(sum(path.from.map((item) => item.amount)), path.total, name);
        assert.equal(sum(comparePeriods(model, all, ROOT, 'group', period, period).map((row) => row.now)), spending, name);
      }
      for (const month of model.months) {
        const spending = monthSummary(model, all, month).spending;
        assert.equal(sum(dailySpending(all, ROOT, month)), spending);
        assert.equal(sum(monthFlow(all, [month]).spending), spending);
      }
    }
  };
  withPlan(plan, check);
  withPlan(plan, check, { aside: [plan.category_groups!.at(-1)!.id], classNames: {}, follow: [] });
});

test('ACT-4: de un movimiento editado se dice solo lo que cambia', () => {
  const before = { id: 'a', date: '2026-12-01', amount: -20, payee: 'Tienda', category: 'Comida', account: 'Banco', memo: '' };
  assert.deepEqual(editedFields(before, { ...before, amount: -25, memo: 'Cena' }), [
    { name: 'Importe', before: -20, after: -25 }, { name: 'Nota', before: '', after: 'Cena' },
  ]);
  const split = { ...before, category: 'Comida + Luz', parts: [{ category: 'Comida', amount: -5 }, { category: 'Luz', amount: -15 }] };
  assert.deepEqual(editedFields(split, { ...split, parts: [{ category: 'Comida', amount: -8 }, { category: 'Luz', amount: -12 }] }), [
    { name: 'Comida', before: -5, after: -8 }, { name: 'Luz', before: -15, after: -12 },
  ]);
  assert.deepEqual(editedFields(before, split), [{ name: 'Categoría', before: 'Comida', after: 'Comida + Luz' }]);
});
