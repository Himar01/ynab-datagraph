// Fechas elegidas: rangos por meses y por días, con números hechos a mano.

import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { agoText, changesText, ofPeriod, periodText, slotLong, slotShort } from '../client/format.ts';
import { comparison, daysIn, monthsBetween, presetPeriod, slotsOf, stepPeriod, wholeMonths, wholeYear } from '../client/period.ts';

const SPAN = wholeMonths('2025-10', '2026-12');
const TODAY = '2026-12-15';
const range = (from: string, to: string) => ({ from, to });

test('la lista de meses cruza el cambio de año', () => {
  assert.deepEqual(monthsBetween('2025-11', '2026-02'), ['2025-11', '2025-12', '2026-01', '2026-02']);
});

test('INT-29: un año entero solo lleva los meses que tienen datos', () => {
  assert.deepEqual(wholeYear('2025', wholeMonths('2025-03', '2026-12')), range('2025-03-01', '2025-12-31'));
  assert.deepEqual(wholeYear('2025', wholeMonths('2024-05', '2026-08')), range('2025-01-01', '2025-12-31'));
  assert.deepEqual(wholeYear('2026', wholeMonths('2024-05', '2026-08')), range('2026-01-01', '2026-08-31'));
  assert.equal(wholeYear('2023', wholeMonths('2024-05', '2026-08')), null);
});

test('INT-15: los atajos acaban en el mes actual y no se salen de los datos', () => {
  assert.deepEqual(presetPeriod(3, SPAN), range('2026-10-01', '2026-12-31'));
  assert.deepEqual(presetPeriod(24, SPAN), SPAN);
  assert.deepEqual(presetPeriod(0, SPAN), SPAN);
});

test('INT-15: las flechas mueven el periodo entero, sin cambiar su duración', () => {
  const back = (from: string, to: string) => stepPeriod(range(from, to), -1, SPAN, TODAY);
  const next = (from: string, to: string) => stepPeriod(range(from, to), 1, SPAN, TODAY);
  assert.deepEqual(back('2026-10-01', '2026-12-31'), range('2026-07-01', '2026-09-30'));
  assert.deepEqual(next('2026-07-01', '2026-09-30'), range('2026-10-01', '2026-12-31'));
  assert.deepEqual(back('2026-03-01', '2026-03-31'), range('2026-02-01', '2026-02-28'));
  // Cerca de los extremos se mueve lo que queda.
  assert.deepEqual(back('2025-12-01', '2026-02-28'), range('2025-10-01', '2025-12-31'));
  assert.deepEqual(back('2026-08-03', '2026-08-17'), range('2026-07-19', '2026-08-02'));
  assert.deepEqual(next('2026-12-01', '2026-12-10'), range('2026-12-06', '2026-12-15'));
  assert.deepEqual(next('2026-12-06', '2026-12-15'), range('2026-12-06', '2026-12-15'));
});

test('INT-17: hasta 31 días se dibuja por días; más, por meses, y se marcan los cortados', () => {
  assert.equal(daysIn(range('2026-08-03', '2026-08-17')), 15);
  assert.equal(slotsOf(range('2026-08-03', '2026-08-17')).length, 15);
  assert.equal(slotsOf(wholeMonths('2026-08')).length, 31);
  const slots = slotsOf(range('2026-08-28', '2026-10-31'));
  assert.deepEqual(slots.map((slot) => [slot.id, slot.from, slot.to, slot.cut]), [
    ['2026-08', '2026-08-28', '2026-08-31', true], ['2026-09', '2026-09-01', '2026-09-30', false], ['2026-10', '2026-10-01', '2026-10-31', false],
  ]);
  assert.match(slotShort(slots[0]!), /\*$/);
  assert.equal(slotLong(slots[0]!), 'agosto de 2026 (días 28 a 31 de 31)');
  // El cambio de hora no quita ni añade días.
  assert.deepEqual([daysIn(range('2026-03-28', '2026-03-30')), daysIn(range('2026-10-24', '2026-10-26'))], [3, 3]);
});

test('GAS-3: con qué se compara cada periodo', () => {
  const compare = (from: string, to: string, kind: '' | 'year' = '') => comparison(range(from, to), kind, wholeMonths('2023-01', '2026-12'), TODAY);
  // En curso: los mismos días transcurridos.
  assert.deepEqual(compare('2026-10-01', '2026-12-31'), {
    now: range('2026-10-01', TODAY), before: range('2026-07-01', '2026-09-15'), other: range('2026-07-01', '2026-09-30'), ongoing: true,
  });
  assert.deepEqual(compare('2026-12-01', '2026-12-31', 'year')!.before, range('2025-12-01', '2025-12-15'));
  // Ya terminado: enteros, aunque los meses midan distinto.
  assert.deepEqual(compare('2026-03-01', '2026-03-31')!.before, range('2026-02-01', '2026-02-28'));
  assert.deepEqual(compare('2026-02-01', '2026-02-28', 'year')!.before, range('2025-02-01', '2025-02-28'));
  assert.deepEqual(compare('2025-02-01', '2025-02-28', 'year')!.before, range('2024-02-01', '2024-02-29'));
  // Por días: los justamente anteriores.
  assert.deepEqual(compare('2026-08-03', '2026-08-17')!.before, range('2026-07-19', '2026-08-02'));
  assert.deepEqual(compare('2026-08-03', '2026-08-17', 'year')!.before, range('2025-08-03', '2025-08-17'));
  assert.equal(compare('2023-02-01', '2023-04-30'), null);
  // Un mes de 31 días en curso el último día, con uno más corto.
  assert.deepEqual(comparison(wholeMonths('2026-03'), '', SPAN, '2026-03-30')!.before, range('2026-02-01', '2026-02-28'));
});

test('INT-16: las fechas elegidas se leen bien', () => {
  const text = (from: string, to: string) => [periodText(range(from, to)), ofPeriod(range(from, to))];
  assert.deepEqual(text('2026-12-01', '2026-12-31'), ['diciembre de 2026', 'de diciembre de 2026']);
  assert.deepEqual(text('2026-10-01', '2026-12-31'), ['oct a dic de 2026', 'de oct a dic de 2026']);
  assert.deepEqual(text('2025-11-01', '2026-02-28'), ['nov 2025 a feb 2026', 'de nov 2025 a feb 2026']);
  assert.deepEqual(text('2026-08-03', '2026-08-17'), ['3 a 17 de agosto de 2026', 'del 3 al 17 de agosto de 2026']);
  assert.deepEqual(text('2026-07-28', '2026-08-17'), ['28 jul a 17 ago de 2026', 'del 28 jul al 17 ago de 2026']);
  assert.deepEqual(text('2026-08-03', '2026-08-03'), ['3 de agosto de 2026', 'del 3 de agosto de 2026']);
});

test('ACT-2 y ACT-3: antigüedad de los datos y resumen de los cambios', () => {
  const ago = (hours: number) => agoText('2026-12-15T10:00:00Z', Date.parse('2026-12-15T10:00:00Z') + hours * 3_600_000);
  assert.deepEqual([ago(0), ago(0.5), ago(1), ago(30), ago(75)], ['ahora mismo', 'hace 30 minutos', 'hace 1 hora', 'hace 1 día', 'hace 3 días']);
  // Si el reloj del servidor va adelantado.
  assert.equal(ago(-1), 'ahora mismo');
  const text = (added: number, edited: number, removed: number, assigned: number, downloaded = 0) => changesText({ added, edited, removed, assigned, downloaded });
  assert.equal(text(3, 1, 0, 2), '3 movimientos nuevos, 1 editado y 2 asignaciones');
  assert.equal(text(0, 1, 2, 0), '1 movimiento editado y 2 borrados');
  assert.equal(text(0, 0, 0, 1), '1 asignación');
  assert.equal(text(0, 0, 0, 0), 'Todo al día, sin cambios');
  assert.equal(text(0, 0, 0, 0, 412), 'Descarga completa: 412 movimientos');
});
