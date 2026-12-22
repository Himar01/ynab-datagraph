// Fechas en las que toca un pago programado, según su frecuencia en YNAB.

const DAYS: Record<string, number> = { daily: 1, weekly: 7, everyOtherWeek: 14, every4Weeks: 28 };
const MONTHS: Record<string, number> = {
  monthly: 1, everyOtherMonth: 2, every3Months: 3, every4Months: 4, twiceAYear: 6, yearly: 12, everyOtherYear: 24,
};

// Fechas desde `from` hasta `until`, ambas incluidas. `first` marca el día del mes: un pago del 31 cae el 30 en los meses cortos.
export function occurrences(first: string, next: string, frequency: string, from: string, until: string): string[] {
  const dates: string[] = [];
  const keep = (date: string): void => {
    if (date >= from && date <= until) dates.push(date);
  };
  const days = DAYS[frequency];
  const months = MONTHS[frequency];
  const day = Number(first.slice(8, 10));
  if (days !== undefined) {
    for (let date = next; date <= until; date = addDays(date, days)) keep(date);
  } else if (months !== undefined) {
    for (let step = 0; monthDay(next, step, 1) <= until; step += months) keep(step === 0 ? next : monthDay(next, step, day));
  } else if (frequency === 'twiceAMonth') {
    const pair = day <= 15 ? [day, day + 15] : [day - 15, day];
    for (let step = 0; monthDay(next, step, 1) <= until; step += 1) {
      for (const each of pair) if (monthDay(next, step, each) >= next) keep(monthDay(next, step, each));
    }
  } else {
    keep(next);
  }
  return dates;
}

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

// El día `day` del mes que está `step` meses después de `date`, o el último si ese mes es más corto.
function monthDay(date: string, step: number, day: number): string {
  const [year, month] = date.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, month + step, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + step, Math.min(day, last))).toISOString().slice(0, 10);
}
