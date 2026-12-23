// Periodos de fechas (INT-15 a INT-17). Las fechas son textos como «2026-12-22», así que se comparan tal cual.

// Los dos días están incluidos.
export interface Period {
  from: string;
  to: string;
}

// Lo que se dibuja en cada posición de un gráfico: un día o un mes.
export interface Slot extends Period {
  // «2026-12-22» o «2026-12».
  id: string;
  // Mes que el periodo elegido no incluye entero.
  cut: boolean;
}

// Duraciones de los atajos, en meses. 0 es todo.
export const LENGTHS = [1, 3, 6, 12, 24, 0];
const MAX_DAYS = 31;

const two = (value: number): string => String(value).padStart(2, '0');
const earliest = (a: string, b: string): string => (a < b ? a : b);
const latest = (a: string, b: string): string => (a > b ? a : b);

export const monthOf = (date: string): string => date.slice(0, 7);

export function addMonths(month: string, count: number): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 + count, 1)).toISOString().slice(0, 7);
}

export function addDays(date: string, count: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + count)).toISOString().slice(0, 10);
}

export function daysInMonth(month: string): number {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

export const lastDay = (month: string): string => `${month}-${two(daysInMonth(month))}`;
export const wholeMonths = (first: string, last = first): Period => ({ from: `${first}-01`, to: lastDay(last) });

export function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  for (let month = first; month <= last; month = addMonths(month, 1)) months.push(month);
  return months;
}

export const monthsIn = (period: Period): string[] => monthsBetween(monthOf(period.from), monthOf(period.to));
export const daysIn = (period: Period): number => Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1;
export const isWhole = (period: Period): boolean => period.from.endsWith('-01') && period.to === lastDay(monthOf(period.to));
export const samePeriod = (a: Period, b: Period): boolean => a.from === b.from && a.to === b.to;

// `span` es todo lo que hay: del primer mes con datos al actual.
export function presetPeriod(length: number, span: Period): Period {
  const from = `${addMonths(monthOf(span.to), 1 - length)}-01`;
  return { from: length === 0 ? span.from : latest(from, span.from), to: span.to };
}

// Escrito como «2026-08-03.2026-08-17». `null` si no son dos fechas en orden.
export function readPeriod(text: string): Period | null {
  const [from = '', to = '', ...rest] = text.split('.');
  const real = (date: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && addDays(date, 0) === date;
  return real(from) && real(to) && rest.length === 0 && from <= to ? { from, to } : null;
}

export function clipPeriod(period: Period, span: Period): Period | null {
  const clipped = { from: latest(period.from, span.from), to: earliest(period.to, span.to) };
  return clipped.from <= clipped.to ? clipped : null;
}

// Un año natural, solo con los meses que tienen datos (INT-29). `null` si no hay ninguno.
export const wholeYear = (year: string, span: Period): Period | null => clipPeriod(wholeMonths(`${year}-01`, `${year}-12`), span);

// Mueve el periodo entero sin cambiar su duración ni salirse de los datos.
export function stepPeriod(period: Period, direction: 1 | -1, span: Period, today: string): Period {
  if (isWhole(period)) {
    const room = direction > 0 ? monthsBetween(monthOf(period.to), monthOf(span.to)) : monthsBetween(monthOf(span.from), monthOf(period.from));
    const count = Math.min(monthsIn(period).length, room.length - 1) * direction;
    return wholeMonths(addMonths(monthOf(period.from), count), addMonths(monthOf(period.to), count));
  }
  const room = direction > 0 ? daysIn({ from: period.to, to: today }) : daysIn({ from: span.from, to: period.from });
  const count = Math.max(0, Math.min(daysIn(period), room - 1)) * direction;
  return { from: addDays(period.from, count), to: addDays(period.to, count) };
}

// Hasta 31 días se dibuja por días; más, por meses (INT-17).
export function slotsOf(period: Period): Slot[] {
  if (daysIn(period) <= MAX_DAYS) {
    return Array.from({ length: daysIn(period) }, (_, index) => {
      const day = addDays(period.from, index);
      return { id: day, from: day, to: day, cut: false };
    });
  }
  return monthSlots(period);
}

export const monthSlots = (period: Period): Slot[] =>
  monthsIn(period).map((month) => {
    const whole = wholeMonths(month);
    const slot = { id: month, from: latest(whole.from, period.from), to: earliest(whole.to, period.to) };
    return { ...slot, cut: !samePeriod(slot, whole) };
  });

export interface Comparison {
  now: Period;
  before: Period;
  // El otro periodo entero, para nombrarlo.
  other: Period;
  // El periodo no ha terminado y se comparan solo los días que han pasado.
  ongoing: boolean;
}

// El periodo anterior o el mismo del año pasado, con los mismos días transcurridos (GAS-3). `null` si no hay datos de entonces.
export function comparison(period: Period, kind: '' | 'year', span: Period, today: string): Comparison | null {
  const whole = isWhole(period);
  const ongoing = period.to > today;
  const now = { from: period.from, to: earliest(period.to, today) };
  let other: Period;
  let before: Period;
  if (whole || kind === 'year') {
    const count = kind === 'year' ? 12 : monthsIn(period).length;
    const back = (date: string): string => {
      const month = addMonths(monthOf(date), 0 - count);
      return `${month}-${two(Math.min(Number(date.slice(8)), daysInMonth(month)))}`;
    };
    other = { from: back(period.from), to: whole ? lastDay(addMonths(monthOf(period.to), 0 - count)) : back(period.to) };
    before = { from: other.from, to: ongoing ? back(today) : other.to };
  } else {
    other = { from: addDays(period.from, 0 - daysIn(period)), to: addDays(period.from, -1) };
    before = other;
  }
  return other.from < span.from ? null : { now, before, other, ongoing };
}
