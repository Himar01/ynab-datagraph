import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { IN_DAYS, IN_POINTS, comparePace, compareSlots, differenceOf, inMoney, isComparable, nearest } from '../client/compare.ts';
import { moneyFormat } from '../client/format.ts';
import { monthSlots, slotsOf, wholeMonths } from '../client/period.ts';

const TODAY = '2026-12-15';
const money = moneyFormat({ iso_code: 'EUR' } as Parameters<typeof moneyFormat>[0], false);
const euros = (...amounts: number[]): number[] => amounts.map((amount) => amount * 1000);
// Los espacios antes de «€» y «%» son de los que no se parten.
const plainText = (text: string): string => text.replace(/\s/g, ' ');
const readings = (comparable: ReturnType<typeof compareSlots>) => (from: number, to: number) => {
  const { tone, main, beside, below } = comparable.read(from, to);
  return [tone, ...[main, beside, below].filter(Boolean).map(plainText)];
};

const YEAR = monthSlots(wholeMonths('2026-01', '2026-12'));
const months = (...pairs: [number, number][]): number[] => {
  const values = Array(12).fill(0) as number[];
  for (const [month, amount] of pairs) values[month - 1] = amount * 1000;
  return values;
};

test('INT-32 e INT-35: el patrimonio sube en verde, y al revés baja en rojo con su propio porcentaje', () => {
  const read = readings(compareSlots(YEAR, months([3, 10_000], [6, 12_500]), inMoney(money, 1), { today: TODAY }));
  assert.deepEqual(read(2, 5), ['good', '▲ 2.500 € · 25 %', 'de mar a jun de 2026']);
  assert.deepEqual(read(5, 2), ['bad', '▼ 2.500 € · 20 %', 'de jun 2026 a mar 2026']);
});

test('INT-32: si sube el gasto es malo, y si sube lo que queda es bueno', () => {
  const spending = readings(compareSlots(YEAR, months([3, 900], [4, 1_200]), inMoney(money, -1), { today: TODAY, grows: true }));
  assert.deepEqual(spending(2, 3), ['bad', '▲ 300 € · 33 %', 'de mar a abr de 2026']);
  assert.deepEqual(spending(3, 2), ['good', '▼ 300 € · 25 %', 'de abr 2026 a mar 2026']);
  const net = readings(compareSlots(YEAR, months([3, -100], [4, 250]), inMoney(money, 1), { today: TODAY, what: 'Lo que te queda' }));
  assert.deepEqual(net(2, 3), ['good', '▲ 350 €', 'Lo que te queda, de mar a abr de 2026']);
});

test('INT-32: el porcentaje no sale cuando no dice nada', () => {
  const share = (from: number, to: number) => differenceOf(from * 1000, to * 1000, 1000).share;
  assert.equal(share(100, 150), 0.5);
  assert.equal(share(100, 0), 1);
  assert.equal(share(0, 150), null);
  assert.equal(share(-100, 150), null);
  assert.equal(share(100, -50), null);
  assert.equal(share(-100, -50), null);
  assert.equal(share(10, 200), null);
  assert.equal(share(20_000, 20_050), null);
  // Menos de medio euro se lee igual.
  assert.deepEqual(differenceOf(100_000, 100_400, 1000), { sign: 0, size: 400, share: null });
});

test('INT-32: ahorro en puntos y edad del dinero en días, sin porcentaje', () => {
  const rates = readings(compareSlots(YEAR, [0.1, 0.25, 0.24, null, ...Array(8).fill(0.24)], IN_POINTS, { today: TODAY }));
  assert.deepEqual(rates(0, 1), ['good', '▲ 15 puntos', 'de ene a feb de 2026']);
  assert.deepEqual(rates(1, 2), ['bad', '▼ 1 punto', 'de feb a mar de 2026']);
  assert.deepEqual(rates(2, 4), ['', 'Igual', 'de mar a may de 2026']);
  const ages = readings(compareSlots(YEAR, [30, 42, ...Array(10).fill(42)], IN_DAYS, { today: TODAY }));
  assert.deepEqual(ages(1, 0), ['bad', '▼ 12 días', 'de feb 2026 a ene 2026']);
});

test('INT-32: avisa del mes en curso y marca los que están cortados', () => {
  const read = readings(compareSlots(YEAR, months([11, 1_000], [12, 400]), inMoney(money, -1), { today: TODAY, grows: true }));
  assert.deepEqual(read(10, 11), ['good', '▼ 600 € · 60 %', 'de nov a dic de 2026 · dic sin terminar']);
  const slots = slotsOf({ from: '2025-08-20', to: '2026-01-31' });
  const cut = readings(compareSlots(slots, slots.map((_, index) => index * 1000), inMoney(money, -1), { today: TODAY, grows: true }));
  assert.equal(cut(0, 1).at(-1), 'de ago* a sept de 2025');
  assert.equal(cut(0, 5).at(-1), 'de ago* 2025 a ene 2026');
});

test('INT-32: por días, y sin elegir los que no han llegado ni los que no tienen dato', () => {
  const slots = slotsOf(wholeMonths('2026-12'));
  const days = compareSlots(slots, slots.map((_, index) => index * 1000), inMoney(money, -1), { today: TODAY });
  assert.deepEqual(readings(days)(4, 14), ['bad', '▲ 10 € · 250 %', 'del 5 dic al 15 dic de 2026']);
  assert.equal(nearest(days, 28), 14);
  assert.equal(nearest(days, -3), 0);
  const holes = compareSlots(YEAR, [null, 1, null, null, 2, ...Array(7).fill(null)], IN_POINTS, { today: TODAY });
  assert.deepEqual([0, 2, 3, 9].map((position) => nearest(holes, position)), [1, 1, 4, 4]);
  assert.equal(nearest(compareSlots(YEAR, Array(12).fill(null), IN_POINTS, { today: TODAY }), 3), -1);
});

test('INT-32: con una sola fecha con datos no hay nada que comparar', () => {
  const only = (...values: (number | null)[]) => isComparable(compareSlots(YEAR, [...values, ...Array(12 - values.length).fill(null)], IN_DAYS, { today: TODAY }));
  assert.deepEqual([only(), only(null, 5), only(4, null, 5)], [false, false, true]);
  assert.equal(isComparable(comparePace({ current: euros(100), average: euros(80, 120), averageMonths: 1 }, 'diciembre', money)), false);
});

test('P-1: en el Resumen, lo gastado entre dos días frente a lo habitual, igual en los dos sentidos', () => {
  // Gasto de cada día: 100, 20, 30, 40. Lo habitual: 80, 40, 40, 40, 40.
  const pace = { current: euros(100, 120, 150, 190), average: euros(80, 120, 160, 200, 240), averageMonths: 6 };
  const comparable = comparePace(pace, 'diciembre', money);
  const read = readings(comparable);
  assert.deepEqual(read(1, 2), ['good', '50 €', 'del 2 al 3 de diciembre', '▼ 30 € menos de lo habitual']);
  assert.deepEqual(read(2, 1), read(1, 2));
  // Desde el día 1 es todo lo acumulado.
  assert.deepEqual(read(0, 1), ['', '120 €', 'del 1 al 2 de diciembre', 'Lo habitual en esos días']);
  assert.equal(nearest(comparable, 20), 3);
  assert.deepEqual(readings(comparePace({ ...pace, average: [] }, 'diciembre', money))(0, 1).at(-1), 'Sin meses anteriores con los que comparar');
});

test('CAL-8: con los importes ocultos no se lee ninguno', () => {
  const hidden = moneyFormat(null, true);
  const read = readings(compareSlots(YEAR, months([3, 10_000], [6, 12_500]), inMoney(hidden, 1), { today: TODAY }));
  assert.equal(read(2, 5)[1], '▲ ••• · 25 %');
});
