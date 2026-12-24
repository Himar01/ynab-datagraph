// El mosaico en conjuntos (GAS-10).

import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NONE, ROOT, breakdown, sum } from '../client/calc.ts';
import type { Model } from '../client/calc.ts';
import { flowsOf } from '../client/detail.ts';
import { inGroups, isOthers, itemIdOf, listed, setsOf } from '../client/sets.ts';
import type { Item } from '../client/sets.ts';
import { MONTH, category, move, withPlan } from './helpers-plan.ts';

// Importes por categoría, en milésimas de lo que se gasta en total.
const PLAN: Record<string, [string, number][]> = {
  casa: [['comida', 500], ['luz', 200], ['agua', 4], ['gas', 3], ['cable', 2]],
  futuro: [['viaje', 6], ['regalo', 5]],
};
const plan = (extra: [string, number][] = []) => ({
  categories: [category('ingresos', 'interno', true), ...Object.entries(PLAN).flatMap(([group, own]) => own.map(([id]) => category(id, group))), ...extra.map(([id]) => category(id, 'casa'))],
  transactions: [
    ...[...Object.values(PLAN).flat(), ...extra].map(([id, amount]) => move('2026-12-02', 0 - amount, { category_id: id })),
    move('2026-12-03', -280, { category_id: null }),
  ],
});
const itemsOf = (model: Model): Item[] => inGroups(model, breakdown(model, model.flows, ROOT, 'category', [MONTH], 0, Infinity).series, 0.01);
const short = (items: Item[]) => items.map(({ id, set, total, inside }) => [id, set, total, inside]);

test('GAS-10: cada grupo tiene su «Otros», y uno pequeño entero es un solo cuadro', () => {
  withPlan(plan(), (model) => {
    const items = itemsOf(model);
    assert.deepEqual(short(listed(items)), [
      ['comida', 'casa', 500, 0], ['luz', 'casa', 200, 0], ['other.casa', 'casa', 9, 3],
      [NONE, '', 280, 0], ['futuro', '', 11, 2],
    ]);
    assert.equal(sum(items.map((item) => item.total)), sum(model.flows.map((flow) => flow.amount)));
    assert.deepEqual(setsOf(items, (item) => item.total).map(({ id, name, items: own }) => [id, name, own.length]), [['casa', 'Casa', 3], ['', '', 2]]);
  });
});

test('GAS-10: el panel enseña justo lo que hay en cada cuadro', () => {
  withPlan(plan([['devuelto', -40]]), (model) => {
    const items = itemsOf(model);
    for (const item of items) {
      assert.equal(sum(flowsOf(model, model.flows, ROOT, [item.level]).map((flow) => flow.amount)), item.total, item.id);
      assert.equal(itemIdOf(item.level), item.id);
    }
    // Una devolución no se esconde en «Otros»: lo dejaría corto.
    assert.deepEqual(short(items.filter((item) => item.total < 0)), [['devuelto', 'casa', -40, 0]]);
    assert.deepEqual(items.filter((item) => isOthers(item.id)).map((item) => item.total), [9]);
  });
});
