import assert from 'node:assert/strict';
import { test } from 'node:test';

import { START, readView, writeView } from '../client/state.ts';
import type { View } from '../client/state.ts';

test('INT-8: la vista se recupera igual desde la dirección', () => {
  const view: View = {
    s: 'gastos', m: '2026-03', n: 24, z: '2026-01.2026-03', xa: ['a1', 'a2'], xc: ['g1'],
    tab: 'evo', v: 'lines', pct: 1, cmp: 'year', d: 31, q: 'café & té', ord: 'amount', grp: 'payee', l: 'A', g: 'g2', c: 'c3', p: '', by: 'payee', o: 1,
    off: ['p1', 'other'], k: 'out', t: ['gasto'],
  };
  assert.deepEqual(readView(writeView(view)), view);
  assert.deepEqual(readView(writeView({ ...START, n: 0 })), { ...START, n: 0 });
});

test('INT-8: la dirección solo lleva lo que difiere de lo normal', () => {
  assert.equal(writeView(START), '#');
  assert.equal(writeView({ ...START, s: 'gastos' }), '#s=gastos');
});

test('una dirección manipulada o antigua no rompe la app', () => {
  for (const hash of ['', '#', '#s=nada&z=2026-01&m=2026-13&n=7&o=-1&by=x&k=y&tab=x&v=x&pct=2&cmp=x&d=32&ord=--date&grp=x', '#%%%', '#m=<script>&n=abc&o=1.5']) {
    assert.deepEqual(readView(hash), START, hash);
  }
});
