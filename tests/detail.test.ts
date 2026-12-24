// El panel lateral y el progreso por categorías, con números hechos a mano.

import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ROOT, averageChange, breakdown, followedCategories, inPeriod, progressOf, sum } from '../client/calc.ts';
import type { Flow } from '../client/calc.ts';
import { flowsOf, innerKind, meanOf, othersId, piecesOf, readLevels, usualOf, writeLevels, yearOf } from '../client/detail.ts';
import type { Level } from '../client/detail.ts';
import { wholeMonths } from '../client/period.ts';
import { MONTH, category, move, withPlan } from './helpers-plan.ts';

const comida = { category_id: 'comida', payee_id: 'tienda' };
const luz = { category_id: 'luz' };
const invertir = { category_id: 'invertir' };
const ingreso = { category_id: 'ingresos', payee_id: 'tienda' };
const total = (list: Flow[]): number => sum(list.map((flow) => flow.amount));
const FULL = wholeMonths(MONTH);

test('INT-18: los niveles abiertos se recuperan desde la dirección, y uno desconocido no vale', () => {
  const levels: Level[] = [{ kind: 'group', id: 'g1' }, { kind: 'category', id: 'c:1' }, { kind: 'out', id: '' }];
  assert.deepEqual(readLevels(writeLevels(levels)), levels);
  assert.deepEqual(readLevels(''), []);
  assert.deepEqual(readLevels('group:g1~raro:x'), []);
});

test('INT-19 e INT-20: cada nivel tiene los movimientos del anterior que le tocan, de mayor a menor', () => {
  const transactions = [
    move('2026-12-01', -10, comida), move('2026-12-02', -40, luz), move('2026-12-03', -5, { category_id: 'comida' }),
    move('2026-12-04', -100, invertir), move('2026-12-05', 900, ingreso), move('2026-11-05', -7, comida), move('2026-12-06', -3),
  ];
  withPlan({ transactions }, (model) => {
    const of = (...levels: Level[]) => inPeriod(flowsOf(model, model.flows, ROOT, levels), FULL);
    const casa: Level = { kind: 'group', id: 'casa' };
    const food: Level = { kind: 'category', id: 'comida' };
    assert.equal(total(of({ kind: 'out', id: '' })), 158);
    assert.equal(total(of(casa)), 55);
    assert.equal(total(of(casa, food)), 15);
    assert.equal(total(of(casa, food, { kind: 'payee', id: 'tienda' })), 10);
    assert.equal(total(of({ kind: 'payee', id: 'tienda' })), 10);
    // Lo que no tiene categoría es a la vez grupo y categoría.
    assert.equal(total(of({ kind: 'group', id: 'none' })), 3);
    assert.equal(total(of({ kind: 'net', id: '' }, { kind: 'in', id: '' })), 900);
    assert.equal(total(of({ kind: 'in', id: '' }, { kind: 'payer', id: 'tienda' })), 900);
    // Dentro de lo que ya está en grande.
    assert.equal(total(inPeriod(flowsOf(model, model.flows, { ...ROOT, group: 'casa' }, [{ kind: 'out', id: '' }]), FULL)), 55);

    assert.deepEqual(piecesOf(model, of(casa), 'category').map(({ id, amount }) => [id, amount]), [['luz', 40], ['comida', 15]]);
    const inner = (levels: Level[], scope = FULL) => innerKind(model, ROOT, levels, scope);
    assert.deepEqual(
      [inner([casa]), inner([food]), inner([food, { kind: 'payee', id: 'tienda' }]), inner([{ kind: 'out', id: '' }]), inner([{ kind: 'in', id: '' }])],
      ['category', 'payee', null, 'group', 'payer'],
    );
    assert.equal(inner([{ kind: 'out', id: '' }], { from: '2026-12-02', to: '2026-12-02' }), 'category');
  });
});

test('INT-18: «Otros» en el panel suma lo mismo que en el gráfico', () => {
  const names = Array.from({ length: 10 }, (_, index) => `cosa${index}`);
  const transactions = names.map((id, index) => move('2026-12-01', -(index + 1) * 10, { category_id: id }));
  withPlan({ transactions, categories: [category('ingresos', 'interno', true), ...names.map((id) => category(id, 'casa'))] }, (model) => {
    const { series } = breakdown(model, model.flows, ROOT, 'category', [MONTH], 0, 7);
    const list = flowsOf(model, model.flows, ROOT, [{ kind: 'other', id: othersId('category', 7) }]);
    assert.equal(total(list), series.at(-1)!.total);
    assert.equal(total(list), 60);
    assert.deepEqual(piecesOf(model, list, 'category').map((piece) => piece.amount), [30, 20, 10]);
    // Lo que hay en «Otros» lo deciden los movimientos de la página, aunque el panel mire otras fechas.
    const seen = model.flows.filter((flow) => flow.categoryId !== 'cosa9');
    assert.equal(total(flowsOf(model, model.flows, ROOT, [{ kind: 'other', id: othersId('category', 7) }], seen)), 20 + 10);
  });
});

test('INT-19: un mes se compara con lo habitual hasta el mismo día, y varios con los anteriores', () => {
  const transactions = [
    move('2026-09-10', -100, comida), move('2026-10-10', -200, comida), move('2026-10-20', -999, comida), move('2026-11-10', -300, comida),
    move('2026-12-10', -500, comida),
  ];
  withPlan({ transactions }, (model) => {
    // Hoy es día 15: lo del 20 de octubre no cuenta.
    assert.deepEqual(usualOf(model, model.flows, FULL), { amount: 200, change: 300, other: null, until: 15 });
    // Hasta un día del mes, también con lo habitual a ese día; no con los días sueltos de antes.
    assert.deepEqual(usualOf(model, model.flows, { from: '2026-10-01', to: '2026-10-25' }), { amount: 100, change: 1_099, other: null, until: 25 });
    assert.equal(usualOf(model, model.flows, wholeMonths('2026-10'))!.until, null);
    // Los días que aún no han llegado no cuentan.
    assert.equal(usualOf(model, model.flows, { from: '2026-12-01', to: '2026-12-25' })!.until, 15);
    assert.deepEqual(usualOf(model, model.flows, wholeMonths('2026-11', MONTH)), { amount: 300, change: 500, other: wholeMonths('2026-09', '2026-10'), until: null });
    assert.equal(usualOf(model, model.flows, { from: '2026-12-10', to: '2026-12-10' }), null);
    assert.equal(usualOf(model, model.flows, wholeMonths('2026-09')), null);
    assert.deepEqual(yearOf(model, FULL), ['2026-09', '2026-10', '2026-11', '2026-12']);
    assert.equal(meanOf(model, ['2026-10', '2026-11', '2026-12'], [100, 300, 9_999]), 200);
  });
});

test('INT-19: si se mira algo de hace más de un año, los 12 meses acaban ahí', () => {
  withPlan({ transactions: [move('2024-01-10', -1, comida), move('2026-12-01', -1, comida)] }, (model) => {
    assert.deepEqual([yearOf(model, FULL)[0], yearOf(model, FULL).at(-1)], ['2026-01', '2026-12']);
    const old = yearOf(model, wholeMonths('2025-06'));
    assert.deepEqual([old.length, old[0], old.at(-1)], [12, '2024-07', '2025-06']);
  });
});

const row = (id: string, budgeted: number, activity: number, balance: number) => ({ ...category(id, 'casa'), budgeted, activity, balance });
const month = (name: string, categories: ReturnType<typeof row>[]) => ({
  month: `${name}-01`, income: 0, budgeted: 0, activity: 0, to_be_budgeted: 0, deleted: false, categories,
});

test('PAT-6: una categoría que pasa de 4.000 a 5.000 sube 1.000', () => {
  const months = [
    month('2026-10', [row('luz', 4_000, 0, 4_000)]),
    month('2026-11', [row('luz', 1_000, 0, 5_000)]),
    month('2026-12', [row('luz', 1_000, -2_500, 3_500)]),
  ];
  withPlan({ months, transactions: [move('2026-10-01', -1, comida)] }, (model) => {
    const steps = progressOf(model, 'luz', ['2026-09', '2026-10', '2026-11', '2026-12']);
    assert.deepEqual(steps.map(({ from, available, change }) => [from, available, change]), [
      [0, 0, 0], [0, 4_000, 4_000], [4_000, 5_000, 1_000], [5_000, 3_500, -1_500],
    ]);
    // Diciembre no ha terminado: no entra en la media.
    assert.equal(averageChange(model, steps.slice(1)), 2_500);
    assert.equal(averageChange(model, steps.slice(3)), null);
  });
});

test('PAT-5: hasta que se eligen, se siguen las cuatro con más disponible', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const categories = [category('ingresos', 'interno', true), ...ids.map((id) => category(id, 'casa'))];
  const months = [month(MONTH, ids.map((id, index) => row(id, 0, 0, id === 'f' ? -900 : (index + 1) * 100)))];
  const plan = { categories, months, transactions: [move('2026-12-01', -1, { category_id: 'a' })] };
  withPlan(plan, (model) => assert.deepEqual(followedCategories(model), ['e', 'd', 'c', 'b']));
  // Las elegidas que ya no existen no cuentan.
  withPlan(plan, (model) => assert.deepEqual(followedCategories(model), ['a', 'f']), { aside: [], classNames: {}, follow: ['a', 'f', 'borrada'] });
  withPlan(plan, (model) => assert.equal(followedCategories(model).length, 4), { aside: [], classNames: {}, follow: ['borrada'] });
});
