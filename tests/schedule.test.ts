import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { occurrences } from '../server/schedule.ts';

const FROM = '2026-12-15';
const UNTIL = '2027-01-31';

test('RES-6: fechas de los pagos programados según su frecuencia', () => {
  const when = (frequency: string, next: string, first = next) => occurrences(first, next, frequency, FROM, UNTIL);
  assert.deepEqual(when('never', '2026-12-20'), ['2026-12-20']);
  assert.deepEqual(when('never', '2027-02-01'), []);
  assert.deepEqual(when('monthly', '2026-12-31'), ['2026-12-31', '2027-01-31']);
  assert.deepEqual(when('everyOtherWeek', '2026-12-20'), ['2026-12-20', '2027-01-03', '2027-01-17', '2027-01-31']);
  assert.deepEqual(when('every4Weeks', '2026-12-20'), ['2026-12-20', '2027-01-17']);
  assert.deepEqual(when('twiceAMonth', '2026-12-20', '2026-10-05'), ['2026-12-20', '2027-01-05', '2027-01-20']);
  assert.deepEqual(when('yearly', '2027-01-10', '2020-01-10'), ['2027-01-10']);
  assert.equal(when('daily', '2026-12-15').length, 48);
  // Un pago atrasado que YNAB aún no ha apuntado sigue por la fecha siguiente.
  assert.deepEqual(when('monthly', '2026-12-10'), ['2027-01-10']);
});

test('RES-6: un pago del día 31 vuelve al 31 después de un mes corto', () => {
  assert.deepEqual(occurrences('2026-01-31', '2026-02-28', 'monthly', '2026-02-01', '2026-04-30'), ['2026-02-28', '2026-03-31', '2026-04-30']);
});
