import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyFilters, sum } from '../client/calc.ts';
import { categoryList, chipsOf, exclusionsOf, flatList, markAll, marksOf, searchList, stateOf, toggleMarks } from '../client/pick.ts';
import type { PickPart } from '../client/pick.ts';
import { category, move, withPlan } from './helpers-plan.ts';

const item = (id: string, name = id) => ({ id, name });
const LIST: PickPart[] = [
  { id: 'A', name: 'Necesario', groups: [{ id: 'casa', name: 'Casa', items: [item('luz', 'Luz'), item('agua', 'Agua')] }, { id: 'salud', name: 'Salud', items: [item('medico', 'Médico')] }] },
  { id: 'C', name: 'Clase C', groups: [{ id: 'ocio', name: 'Ocio y Peluquería', items: [item('cine', '🎬 Cine'), item('pelo', '💇 Peluquería'), item('varios', 'Varios')] }] },
  { id: 'none', name: 'Sin clase', groups: [{ id: 'none', name: 'Sin categoría', items: [item('none', 'Sin categoría')] }] },
];
const [casa, salud] = LIST[0]!.groups;
const ocio = LIST[1]!.groups[0]!;
const texts = (excluded: string[]) => chipsOf(LIST, excluded, 'categorías').map((chip) => chip.text);

test('INT-25: marcar un grupo marca todo lo que tiene dentro, y a medias lo indica', () => {
  const all = markAll(LIST);
  assert.equal(all.size, 7);
  const without = toggleMarks(all, [casa!.items[0]!]);
  assert.equal(stateOf(without, casa!.items), 'some');
  assert.equal(stateOf(without, salud!.items), 'all');
  // Lo que está a medias se completa; lo que está entero se quita.
  assert.equal(stateOf(toggleMarks(without, casa!.items), casa!.items), 'all');
  assert.equal(stateOf(toggleMarks(all, casa!.items), casa!.items), 'none');
  // El borrador no cambia lo de partida: por eso «Cancelar» no tiene que deshacer nada.
  assert.equal(all.size, 7);
});

test('INT-27: lo marcado se guarda como lo que falta, y vuelve igual', () => {
  for (const excluded of [[], ['luz'], ['casa'], ['casa', 'cine'], ['none'], ['casa', 'salud', 'ocio']]) {
    assert.deepEqual(exclusionsOf(LIST, marksOf(LIST, excluded)), excluded);
  }
  // Un grupo que falta entero se guarda como grupo, y lo que ya no existe se olvida.
  assert.deepEqual(exclusionsOf(LIST, marksOf(LIST, ['agua', 'luz', 'borrada'])), ['casa']);
  assert.deepEqual(exclusionsOf(LIST, new Set()), ['casa', 'salud', 'ocio', 'none']);
  const accounts = flatList([item('a'), item('b')]);
  assert.deepEqual(exclusionsOf(accounts, new Set()), ['a', 'b']);
  assert.deepEqual(exclusionsOf(accounts, marksOf(accounts, ['b'])), ['b']);
});

test('INT-26: buscar no distingue tildes ni mayúsculas y conserva el grupo y la clase', () => {
  const found = (query: string) => searchList(LIST, query).map((part) => [part.name, ...part.groups.map((group) => [group.name, ...group.items.map((one) => one.id)])]);
  assert.deepEqual(found('MEDICO'), [['Necesario', ['Salud', 'medico']]]);
  assert.deepEqual(found(' cin '), [['Clase C', ['Ocio y Peluquería', 'cine']]]);
  // Si coincide el grupo, sale entero.
  assert.deepEqual(found('peluq'), [['Clase C', ['Ocio y Peluquería', 'cine', 'pelo', 'varios']]]);
  assert.deepEqual(found('nada'), []);
  assert.equal(searchList(LIST, '  '), LIST);
});

test('INT-30: el aviso dice lo que se ve si es poco, y si no, lo que falta', () => {
  assert.deepEqual(texts([]), []);
  assert.deepEqual(texts(['luz']), ['Sin Luz']);
  assert.deepEqual(texts(['luz', 'cine']), ['Sin Luz', 'Sin 🎬 Cine']);
  assert.deepEqual(texts(['casa', 'salud']), ['Sin Necesario']);
  assert.deepEqual(texts(['none']), ['Sin lo que no tiene categoría']);
  assert.deepEqual(texts(['agua', 'salud', 'cine', 'pelo', 'none']), ['Solo Luz y Varios']);
  assert.deepEqual(texts(['luz', 'medico', 'cine', 'pelo']), ['Solo Agua, Varios y lo que no tiene categoría']);
  assert.deepEqual(texts(['casa', 'ocio', 'none']), ['Solo Salud']);
  assert.deepEqual(texts(['casa', 'salud', 'ocio', 'none']), ['Sin Necesario', 'Sin Clase C', 'Sin lo que no tiene categoría']);
  const many = flatList(Array.from({ length: 12 }, (_, index) => item(`c${index}`)));
  assert.deepEqual(chipsOf(many, ['c1', 'c2', 'c3', 'c4'], 'cuentas'), [{ text: 'Sin 4 cuentas', excluded: [] }]);
});

test('INT-30: al quitar un aviso vuelve solo lo suyo', () => {
  const chips = chipsOf(LIST, ['casa', 'cine'], 'categorías');
  assert.deepEqual(chips, [{ text: 'Sin Casa', excluded: ['cine'] }, { text: 'Sin 🎬 Cine', excluded: ['casa'] }]);
  const twins: PickPart[] = [{ id: '', name: '', groups: [{ id: 'g', name: 'Casa', items: [item('x', 'Otros'), item('y')] }, { id: 'h', name: 'Ocio', items: [item('z', 'Otros'), item('w')] }] }];
  assert.deepEqual(chipsOf(twins, ['x'], 'categorías').map((chip) => chip.text), ['Sin Otros (Casa)']);
});

test('INT-25: la lista sale del plan y filtra lo mismo que se marca', () => {
  const transactions = [move('2026-12-02', -300, { category_id: 'comida' }), move('2026-12-02', -40, { category_id: 'luz' }), move('2026-12-02', -5, { category_id: 'invertir' })];
  withPlan({ transactions, categories: [category('ingresos', 'interno', true), category('comida', 'casa'), category('luz', 'casa'), category('invertir', 'futuro')] }, (model) => {
    const { groups, categories } = model.filterable;
    const list = categoryList(model, groups.map(({ id, short }) => ({ id, name: short })), categories);
    assert.deepEqual(list.map((part) => [part.name, part.groups.map((group) => [group.name, group.items.length])]), [['Clase A', [['Casa', 2]]], ['Clase C', [['Futuro', 1]]]]);
    const only = exclusionsOf(list, new Set(['luz']));
    assert.deepEqual(only, ['comida', 'futuro']);
    assert.equal(sum(applyFilters(model.flows, { accounts: [], categories: only }).map((flow) => flow.amount)), 40);
  });
});
