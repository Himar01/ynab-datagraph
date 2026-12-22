import { useMemo, useState } from 'react';

import type { OverviewResponse } from '../api.ts';
import { netWorth, totals } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { longDate, longMonth, plural, slotShort } from '../format.ts';
import type { Money } from '../format.ts';
import { ageOption, netWorthOption } from '../options.ts';
import { ChartOrTable, Legend } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { monthSlots } from '../period.ts';
import { Segmented } from '../pieces.tsx';
import { useTheme } from '../theme.ts';
import { go } from '../useView.ts';

const ACCOUNT_TYPES: Record<string, string> = {
  checking: 'Corriente',
  savings: 'Ahorro',
  cash: 'Efectivo',
  creditCard: 'Tarjeta de crédito',
  lineOfCredit: 'Línea de crédito',
  otherAsset: 'Activo',
  otherLiability: 'Deuda',
  mortgage: 'Hipoteca',
  autoLoan: 'Préstamo de coche',
  studentLoan: 'Préstamo de estudios',
  personalLoan: 'Préstamo personal',
  medicalDebt: 'Deuda médica',
  otherDebt: 'Otra deuda',
};

export function Patrimonio(props: SectionProps & { overview: OverviewResponse }) {
  const { model, view, money, overview } = props;
  // El futuro no tiene saldo.
  const slots = useMemo(() => props.slots.filter((slot) => slot.from <= model.today), [props.slots, model]);
  const byDay = slots[0]!.id.length === 10;
  const theme = useTheme();
  const [showEmpty, setShowEmpty] = useState(false);
  const accounts = useMemo(() => netWorth(model, slots.map((slot) => slot.to), view.xa), [model, slots, view.xa]);
  const visible = useMemo(() => accounts.filter((account) => !view.off.includes(account.id)), [accounts, view.off]);
  const total = useMemo(() => totals(visible, slots.length), [visible, slots]);
  const split = view.v === 'split';
  const option = useMemo(() => netWorthOption(slots, visible, total, split, theme, money), [slots, visible, total, split, theme, money]);

  const last = (account: { values: number[] }): number => account.values.at(-1)!;
  const change = total.at(-1)! - total[0]!;
  const since = byDay ? `el ${longDate(slots[0]!.id)}` : `en ${longMonth(slots[0]!.id)}`;
  const empty = accounts.filter((account) => last(account) === 0).length;
  // Primero lo que se tiene y después lo que se debe, cada uno de mayor a menor.
  const listed = accounts
    .filter((account) => showEmpty || last(account) !== 0)
    .sort((a, b) => Number(last(a) < 0) - Number(last(b) < 0) || Math.abs(last(b)) - Math.abs(last(a)));
  const firstOwed = listed.findIndex((account) => last(account) < 0);
  const inTable = visible.filter((account) => account.values.some((value) => value !== 0));

  return (
    <>
      <h1>
        {slots.at(-1)!.to >= model.today ? 'Tienes' : 'Tenías'} {money.short(total.at(-1)!)}
      </h1>
      <p className="muted lead-small">
        {slots.length > 1 && (change === 0 ? `Igual que ${since}.` : `${money.short(Math.abs(change))} ${change > 0 ? 'más' : 'menos'} que ${since}.`)}
        {view.xc.length > 0 && ' El filtro de categorías no afecta al patrimonio.'}
      </p>
      <div className="split">
        <ChartOrTable
          id="patrimonio"
          view={view}
          chart={<Chart label={`Patrimonio al final de cada ${byDay ? 'día' : 'mes'}`} option={option} />}
          head={[byDay ? 'Día' : 'Mes', ...inTable.map((account) => account.name), 'Total']}
          rows={slots
            .map((slot, index) => [slotShort(slot), ...inTable.map((account) => money.full(account.values[index]!)), money.full(total[index]!)])
            .reverse()}
        >
          <Segmented
            label="Mostrar"
            options={[{ value: '', text: 'Total' }, { value: 'split', text: 'Tengo y debo' }]}
            value={split ? 'split' : ''}
            onChange={(v) => go({ v })}
          />
        </ChartOrTable>
        <div>
          <h2>¿Dónde está mi dinero?</h2>
          <Legend
            bars
            money={money}
            off={view.off}
            items={listed.map((account, index) => ({
              id: account.id,
              name: account.name,
              heading: firstOwed < 0 ? undefined : index === firstOwed ? 'Lo que debes' : index === 0 ? 'Lo que tienes' : undefined,
              detail: `${ACCOUNT_TYPES[account.type] ?? account.type}${account.onBudget ? '' : ', fuera del presupuesto'}`,
              color: theme.series[0]!,
              amount: last(account),
            }))}
          />
          {empty > 0 && (
            <button type="button" className="link" onClick={() => setShowEmpty(!showEmpty)}>
              {showEmpty ? 'Ocultar las cuentas a cero' : `Ver ${plural(empty, 'cuenta a cero', 'cuentas a cero')}`}
            </button>
          )}
        </div>
      </div>
      <AgeOfMoney {...props} />
      {overview.firstDate && overview.lastDate && (
        <p className="muted foot">
          {accountProblems(overview, money).length === 0 && 'Los saldos de YNAB coinciden con la suma de sus transacciones. '}
          {plural(overview.transactions, 'transacción', 'transacciones')}, del {longDate(overview.firstDate)} al {longDate(overview.lastDate)}.
        </p>
      )}
    </>
  );
}

function AgeOfMoney(props: SectionProps) {
  const { model, view, money, period } = props;
  const theme = useTheme();
  // YNAB la da por meses enteros.
  const slots = useMemo(() => monthSlots(period).map((slot) => ({ ...slot, cut: false })), [period]);
  const ages = useMemo(() => slots.map((slot) => model.ageOfMoney[slot.id] ?? null), [model, slots]);
  const option = useMemo(() => ageOption(slots, ages, theme, money), [slots, ages, theme, money]);
  const last = ages.findLast((age) => age !== null);
  if (last === undefined) return null;
  const note = (
    <p className="muted">
      Unos <b>{plural(last!, 'día', 'días')}</b> desde que entra hasta que sale, según YNAB. Cuantos más, más margen tienes.
      {(view.xa.length > 0 || view.xc.length > 0) && ' Los filtros no le afectan.'}
    </p>
  );
  return (
    <section className="card age">
      <h2>¿Cuánto tarda mi dinero en gastarse?</h2>
      {slots.length === 1 ? (
        note
      ) : (
        <ChartOrTable
          id="edad"
          view={view}
          chart={<Chart label="Edad del dinero de cada mes, en días" option={option} />}
          head={['Mes', 'Días']}
          rows={slots.map((slot, index) => [slotShort(slot), ages[index] === null ? 'Sin dato' : String(ages[index])]).reverse()}
        >
          {note}
        </ChartOrTable>
      )}
    </section>
  );
}

export function accountProblems(overview: OverviewResponse, money: Money): string[] {
  const problems = overview.accounts
    .filter((account) => account.balance !== account.computedBalance)
    .map((account) => `${account.name} no cuadra con YNAB: hay ${money.full(Math.abs(account.balance - account.computedBalance))} de diferencia.`);
  if (overview.brokenSplits > 0) problems.push(`Transacciones divididas que no suman su total: ${overview.brokenSplits}.`);
  return problems;
}
