import type { CurrencyFormat } from '../server/ynab/types.ts';

export interface Money {
  full: (amount: number) => string;
  short: (amount: number) => string;
}

// Los importes llegan en milésimas. Con `hidden` no se muestra ninguno (CAL-8).
export function moneyFormat(currency: CurrencyFormat | null, hidden: boolean): Money {
  if (hidden) return { full: () => '•••', short: () => '•••' };
  const base: Intl.NumberFormatOptions = currency
    ? { style: 'currency', currency: currency.iso_code, useGrouping: 'always' }
    : { useGrouping: 'always' };
  const full = new Intl.NumberFormat('es-ES', { ...base, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const short = new Intl.NumberFormat('es-ES', { ...base, minimumFractionDigits: 0, maximumFractionDigits: 0 });
  // `+ 0` evita que un cero negativo se muestre como «-0 €».
  return {
    full: (amount) => full.format(amount / 1000 + 0),
    short: (amount) => short.format(Math.round(amount / 1000) + 0),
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
