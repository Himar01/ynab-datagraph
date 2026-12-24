import type { ChangeCounts } from '../server/changes.ts';
import type { FullReason } from '../server/sync.ts';
import type { CurrencyFormat } from '../server/ynab/types.ts';
import { LOCALE, tr } from '../server/language.ts';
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
    ? { style: 'currency', currency: currency.iso_code, currencyDisplay: 'narrowSymbol', useGrouping: 'always' }
    : { useGrouping: 'always' };
  const full = new Intl.NumberFormat(LOCALE, { ...base, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const short = new Intl.NumberFormat(LOCALE, { ...base, minimumFractionDigits: 0, maximumFractionDigits: 0 });
  // `+ 0` evita que un cero negativo se muestre como «-0 €».
  return {
    full: (amount) => full.format(amount / 1000 + 0),
    short: (amount) => short.format(Math.round(amount / 1000) + 0),
    signed: (amount) => `${Math.round(amount / 1000) > 0 ? '+' : ''}${short.format(Math.round(amount / 1000) + 0)}`,
  };
}

const monthDate = (month: string): Date => new Date(`${month}-01T00:00:00`);

export const shortMonth = (month: string): string =>
  monthDate(month).toLocaleDateString(LOCALE, { month: 'short', year: '2-digit' });

export const longMonth = (month: string): string =>
  monthDate(month).toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });

export const longDate = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });

export const shortDate = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });

export const monthName = (month: string): string => monthDate(month).toLocaleDateString(LOCALE, { month: 'long' });

export const percent = (value: number): string =>
  value.toLocaleString(LOCALE, { style: 'percent', maximumFractionDigits: 0 });

export const plural = (count: number, one: string, many: string): string => `${count.toLocaleString(LOCALE)} ${count === 1 ? one : many}`;

// ---------- Fechas elegidas ----------

const monthOnly = (month: string): string => monthDate(month).toLocaleDateString(LOCALE, { month: 'short' });
const isOneMonth = (period: Period): boolean => isWhole(period) && monthOf(period.from) === monthOf(period.to);

function ends({ from, to }: Period): [string, string] {
  const [first, last] = [from.slice(0, 4), to.slice(0, 4)];
  if (!isWhole({ from, to }) && monthOf(from) === monthOf(to)) return [String(Number(from.slice(8))), longDate(to)];
  const name = (date: string): string => (isWhole({ from, to }) ? monthOnly(monthOf(date)) : shortDate(date));
  return first === last ? [name(from), tr(`${name(to)} de ${last}`, `${name(to)} ${last}`)] : [`${name(from)} ${first}`, `${name(to)} ${last}`];
}

export function periodText(period: Period): string {
  if (isOneMonth(period)) return longMonth(monthOf(period.from));
  return period.from === period.to ? longDate(period.from) : ends(period).join(tr(' a ', ' to '));
}

// Para usarlo dentro de una frase: «de diciembre de 2026», «del 3 al 17 de agosto de 2026».
export function ofPeriod(period: Period): string {
  if (isOneMonth(period)) return tr(`de ${periodText(period)}`, `in ${periodText(period)}`);
  if (period.from === period.to) return tr(`del ${periodText(period)}`, `on ${periodText(period)}`);
  const [from, to] = ends(period);
  return tr(isWhole(period) ? `de ${from} a ${to}` : `del ${from} al ${to}`, `from ${from} to ${to}`);
}

export const inPeriodText = (period: Period): string => (isOneMonth(period) ? tr(`en ${periodText(period)}`, `in ${periodText(period)}`) : ofPeriod(period));

const isDay = (slot: Slot): boolean => slot.id.length === 10;

// Los meses que las fechas elegidas no incluyen enteros llevan un asterisco (INT-17).
export const slotShort = (slot: Slot): string => (isDay(slot) ? shortDate(slot.id) : `${shortMonth(slot.id)}${slot.cut ? '*' : ''}`);
export const slotLong = (slot: Slot): string =>
  isDay(slot) ? longDate(slot.id) : `${longMonth(slot.id)}${slot.cut ? ` (${tr('días', 'days')} ${Number(slot.from.slice(8))} ${tr('a', 'to')} ${Number(slot.to.slice(8))} ${tr('de', 'of')} ${daysInMonth(slot.id)})` : ''}`;

// Entre dos fechas de un gráfico, en el orden en que se han elegido: «de mar a jun de 2026» (INT-35).
export function betweenSlots(from: Slot, to: Slot): string {
  const name = (slot: Slot): string => (isDay(slot) ? shortDate(slot.id) : `${monthOnly(slot.id)}${slot.cut ? '*' : ''}`);
  const [first, last] = [from.id.slice(0, 4), to.id.slice(0, 4)];
  const [of, until] = tr(isDay(from) ? ['del', 'al'] : ['de', 'a'], ['from', 'to']);
  // Hacia atrás van los dos años: «de sept a mar de 2026» parecería de un año al siguiente.
  return first === last && from.id < to.id
    ? `${of} ${name(from)} ${until} ${name(to)} ${tr('de ', '')}${last}`
    : `${of} ${name(from)} ${first} ${until} ${name(to)} ${last}`;
}

// ---------- Actualizaciones ----------

const AGO = new Intl.RelativeTimeFormat(LOCALE);

export function agoText(then: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(then)) / 60_000);
  if (minutes < 1) return tr('ahora mismo', 'just now');
  if (minutes < 60) return AGO.format(-minutes, 'minute');
  return minutes < 24 * 60 ? AGO.format(-Math.floor(minutes / 60), 'hour') : AGO.format(-Math.floor(minutes / (24 * 60)), 'day');
}

export const dateTime = (when: string): string =>
  new Date(when).toLocaleString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

// Por qué se descarga todo (ACT-10, ACT-11).
export const DOWNLOAD_REASONS: Record<FullReason, string> = {
  first: tr('Es la primera descarga.', 'This is the first download.'),
  asked: tr('Has pedido la descarga completa.', 'You asked for the full download.'),
  matched: tr('YNAB ha emparejado movimientos con los del banco. Así no se cuentan dos veces.', 'YNAB has matched transactions with those from the bank. This way they are not counted twice.'),
  gap: tr('El saldo de una cuenta no cuadraba.', 'An account balance did not add up.'),
  weekly: tr('Tocaba la revisión semanal.', 'The weekly review was due.'),
};

// «3 movimientos nuevos, 1 editado y 2 asignaciones» (ACT-3).
export function changesText({ added, edited, removed, assigned, downloaded }: ChangeCounts): string {
  if (downloaded > 0) return `${tr('Descarga completa', 'Full download')}: ${plural(downloaded, tr('movimiento', 'transaction'), tr('movimientos', 'transactions'))}`;
  const moves = ([[added, tr('nuevo', 'new')], [edited, tr('editado', 'edited')], [removed, tr('borrado', 'deleted')]] as const)
    .filter(([count]) => count > 0)
    .map(([count, name], index) =>
      index === 0
        ? plural(count, tr(`movimiento ${name}`, `${name} transaction`), tr(`movimientos ${name}s`, `${name} transactions`))
        : plural(count, name, tr(`${name}s`, name)),
    );
  const all = [...moves, ...(assigned > 0 ? [plural(assigned, tr('asignación', 'assignment'), tr('asignaciones', 'assignments'))] : [])];
  return all.length === 0 ? tr('Todo al día, sin cambios', 'Up to date, no changes') : new Intl.ListFormat(LOCALE).format(all);
}
