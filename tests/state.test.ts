import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { wholeMonths } from '../client/period.ts';
import { START, periodOf, readView, withPeriod, writeView } from '../client/state.ts';
import type { View } from '../client/state.ts';

test('INT-8: la vista se recupera igual desde la dirección', () => {
  const view: View = {
    s: 'gastos', n: 24, r: '2026-08-03.2026-08-17', xa: ['a1', 'a2'], xc: ['g1'],
    tab: 'evo', v: 'lines', pct: 1, cmp: 'year', q: 'café & té', ord: 'amount', grp: 'payee', l: 'A', g: 'g2', c: 'c3', p: '', by: 'payee', o: 1,
    off: ['p1', 'other'], k: 'out', a: 'cuenta', t: ['gasto'], det: 'group:g2~category:c3', dr: '2026-08-03.2026-08-03',
  };
  assert.deepEqual(readView(writeView(view)), view);
  assert.deepEqual(readView(writeView({ ...START, n: 0 })), { ...START, n: 0 });
  assert.equal(readView('#s=ajustes&tab=mov').tab, 'mov');
  // Una pestaña de otra sección no vale.
  assert.equal(readView('#s=ajustes&tab=evo').tab, '');
});

test('INT-8: la dirección solo lleva lo que difiere de lo normal', () => {
  assert.equal(writeView(START), '#');
  assert.equal(writeView({ ...START, s: 'gastos' }), '#s=gastos');
});

test('una dirección manipulada o antigua no rompe la app', () => {
  for (const hash of [
    '', '#', '#s=nada&z=2026-01&m=2026-13&n=7&o=-1&by=x&k=y&tab=x&v=x&pct=2&cmp=x&det=x:1&dr=2026-08-03.2026-08-03&ord=--date&grp=x', '#%%%', '#m=<script>&n=abc&o=1.5',
    '#r=2026-08', '#r=2026-02-30.2026-03-01', '#r=2026-08-17.2026-08-03', '#r=2026-08-03.2026-08-17.x',
  ]) {
    assert.deepEqual(readView(hash), START, hash);
  }
});

const SPAN = wholeMonths('2024-05', '2026-12');

test('INT-15: cada vista empieza con sus fechas y las elegidas mandan', () => {
  const of = (hash: string): string[] => Object.values(periodOf(readView(hash), SPAN));
  assert.deepEqual(of('#s=gastos'), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(of('#s=flujo'), ['2026-01-01', '2026-12-31']);
  assert.deepEqual(of('#s=ajustes&tab=mov'), ['2024-05-01', '2026-12-31']);
  assert.deepEqual(of('#s=flujo&n=1'), ['2026-12-01', '2026-12-31']);
  assert.deepEqual(of('#s=flujo&n=3&r=2026-08-03.2026-08-17'), ['2026-08-03', '2026-08-17']);
  // Fuera de los datos se recorta, y si no queda nada se vuelve a lo normal.
  assert.deepEqual(of('#s=gastos&r=2020-01-01.2024-06-30'), ['2024-05-01', '2024-06-30']);
  assert.deepEqual(of('#s=gastos&r=2020-01-01.2020-06-30'), ['2026-12-01', '2026-12-31']);
});

test('INT-15: unas fechas que coinciden con un atajo se guardan como atajo', () => {
  assert.deepEqual(withPeriod(wholeMonths('2026-10', '2026-12'), SPAN), { n: 3, r: '' });
  assert.deepEqual(withPeriod(SPAN, SPAN), { n: 0, r: '' });
  assert.deepEqual(withPeriod(wholeMonths('2026-09', '2026-11'), SPAN), { n: -1, r: '2026-09-01.2026-11-30' });
});
