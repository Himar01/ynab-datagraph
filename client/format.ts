import type { ChangeCounts } from '../server/changes.ts';
import type { FullReason } from '../server/sync.ts';
import type { CurrencyFormat } from '../server/ynab/types.ts';
import { daysInMonth, isWhole, monthOf } from './period.ts';
import type { Period, Slot } from './period.ts';

export interface Money {
  full: (amount: number) => string;
  short: (amount: number) => string;
  // Como `short`, con «+» delante de lo que sube.
  signed: (amount: number) => string;
}

// Los importes llegan en milésimas. Con `hidden` no se muestra ninguno (CAL-8).
export function moneyFormat(currency: CurrencyFormat | null, hidden: boolean): Money {
  if (hidden) return { full: () => '•••', short: () => '•••', signed: () => '•••' };
  const base: Intl.NumberFormatOptions = currency
    ? { style: 'currency', currency: currency.iso_code, useGrouping: 'always' }
    : { useGrouping: 'always' };
  const full = new Intl.NumberFormat('es-ES', { ...base, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const short = new Intl.NumberFormat('es-ES', { ...base, minimumFractionDigits: 0, maximumFractionDigits: 0 });
  // `+ 0` evita que un cero negativo se muestre como «-0 €».
  return {
    full: (amount) => full.format(amount / 1000 + 0),
    short: (amount) => short.format(Math.round(amount / 1000) + 0),
    signed: (amount) => `${Math.round(amount / 1000) > 0 ? '+' : ''}${short.format(Math.round(amount / 1000) + 0)}`,
  };
}

const monthDate = (month: string): Date => new Date(`${month}-01T00:00:00`);

export const shortMonth = (month: string): string =>
  monthDate(month).toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });

export const longMonth = (month: string): string =>
  monthDate(month).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

export const longDate = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

export const shortDate = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

export const monthName = (month: string): string => monthDate(month).toLocaleDateString('es-ES', { month: 'long' });

export const percent = (value: number): string =>
  value.toLocaleString('es-ES', { style: 'percent', maximumFractionDigits: 0 });

export const plural = (count: number, one: string, many: string): string => `${count.toLocaleString('es-ES')} ${count === 1 ? one : many}`;

// ---------- Fechas elegidas ----------

const monthOnly = (month: string): string => monthDate(month).toLocaleDateString('es-ES', { month: 'short' });
const isOneMonth = (period: Period): boolean => isWhole(period) && monthOf(period.from) === monthOf(period.to);

function ends({ from, to }: Period): [string, string] {
  const [first, last] = [from.slice(0, 4), to.slice(0, 4)];
  if (!isWhole({ from, to }) && monthOf(from) === monthOf(to)) return [String(Number(from.slice(8))), longDate(to)];
  const name = (date: string): string => (isWhole({ from, to }) ? monthOnly(monthOf(date)) : shortDate(date));
  return first === last ? [name(from), `${name(to)} de ${last}`] : [`${name(from)} ${first}`, `${name(to)} ${last}`];
}

export function periodText(period: Period): string {
  if (isOneMonth(period)) return longMonth(monthOf(period.from));
  return period.from === period.to ? longDate(period.from) : ends(period).join(' a ');
}

// Para usarlo dentro de una frase: «de diciembre de 2026», «del 3 al 17 de agosto de 2026».
export function ofPeriod(period: Period): string {
  if (isOneMonth(period)) return `de ${periodText(period)}`;
  if (period.from === period.to) return `del ${periodText(period)}`;
  const [from, to] = ends(period);
  return isWhole(period) ? `de ${from} a ${to}` : `del ${from} al ${to}`;
}

export const inPeriodText = (period: Period): string => (isOneMonth(period) ? `en ${periodText(period)}` : ofPeriod(period));

const isDay = (slot: Slot): boolean => slot.id.length === 10;

// Los meses que las fechas elegidas no incluyen enteros llevan un asterisco (INT-17).
export const slotShort = (slot: Slot): string => (isDay(slot) ? shortDate(slot.id) : `${shortMonth(slot.id)}${slot.cut ? '*' : ''}`);
export const slotLong = (slot: Slot): string =>
  isDay(slot) ? longDate(slot.id) : `${longMonth(slot.id)}${slot.cut ? ` (días ${Number(slot.from.slice(8))} a ${Number(slot.to.slice(8))} de ${daysInMonth(slot.id)})` : ''}`;

// Entre dos fechas de un gráfico, en el orden en que se han elegido: «de mar a jun de 2026» (INT-35).
export function betweenSlots(from: Slot, to: Slot): string {
  const name = (slot: Slot): string => (isDay(slot) ? shortDate(slot.id) : `${monthOnly(slot.id)}${slot.cut ? '*' : ''}`);
  const [first, last] = [from.id.slice(0, 4), to.id.slice(0, 4)];
  const [of, until] = isDay(from) ? ['del', 'al'] : ['de', 'a'];
  // Hacia atrás van los dos años: «de sept a mar de 2026» parecería de un año al siguiente.
  return first === last && from.id < to.id
    ? `${of} ${name(from)} ${until} ${name(to)} de ${last}`
    : `${of} ${name(from)} ${first} ${until} ${name(to)} ${last}`;
}

// ---------- Actualizaciones ----------

const AGO = new Intl.RelativeTimeFormat('es-ES');

export function agoText(then: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(then)) / 60_000);
  if (minutes < 1) return 'ahora mismo';
  if (minutes < 60) return AGO.format(-minutes, 'minute');
  return minutes < 24 * 60 ? AGO.format(-Math.floor(minutes / 60), 'hour') : AGO.format(-Math.floor(minutes / (24 * 60)), 'day');
}

export const dateTime = (when: string): string =>
  new Date(when).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// Por qué se descarga todo (ACT-10, ACT-11).
export const DOWNLOAD_REASONS: Record<FullReason, string> = {
  first: 'Es la primera descarga.',
  asked: 'Has pedido la descarga completa.',
  matched: 'YNAB ha emparejado movimientos con los del banco. Así no se cuentan dos veces.',
  gap: 'El saldo de una cuenta no cuadraba.',
  weekly: 'Tocaba la revisión semanal.',
};

// «3 movimientos nuevos, 1 editado y 2 asignaciones» (ACT-3).
export function changesText({ added, edited, removed, assigned, downloaded }: ChangeCounts): string {
  if (downloaded > 0) return `Descarga completa: ${plural(downloaded, 'movimiento', 'movimientos')}`;
  const moves = ([[added, 'nuevo'], [edited, 'editado'], [removed, 'borrado']] as const)
    .filter(([count]) => count > 0)
    .map(([count, name], index) => plural(count, index === 0 ? `movimiento ${name}` : name, index === 0 ? `movimientos ${name}s` : `${name}s`));
  const all = [...moves, ...(assigned > 0 ? [plural(assigned, 'asignación', 'asignaciones')] : [])];
  return all.length === 0 ? 'Todo al día, sin cambios' : new Intl.ListFormat('es-ES').format(all);
}
