import { useMemo, useState } from 'react';

import type { OverviewResponse } from '../api.ts';
import { netWorth, totals } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { longDate, longMonth, shortMonth } from '../format.ts';
import type { Money } from '../format.ts';
import { ageOption, netWorthOption } from '../options.ts';
import { ChartOrTable, Legend, Segmented, monthZoom, plural } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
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
  const { model, view, money, months, overview } = props;
  const zoom = monthZoom(props, months);
  const theme = useTheme();
  const [showEmpty, setShowEmpty] = useState(false);
  const accounts = useMemo(() => netWorth(model, months, view.xa), [model, months, view.xa]);
  const visible = useMemo(() => accounts.filter((account) => !view.off.includes(account.id)), [accounts, view.off]);
  const total = useMemo(() => totals(visible, months.length), [visible, months]);
  const split = view.v === 'split';
  const option = useMemo(() => netWorthOption(months, visible, total, split, theme, money), [months, visible, total, split, theme, money]);

  const last = (account: { values: number[] }): number => account.values.at(-1)!;
  const change = total.at(-1)! - total[0]!;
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
        {months.at(-1) === model.current ? 'Tienes' : 'Tenías'} {money.short(total.at(-1)!)}
      </h1>
      <p className="muted lead-small">
        {months.length > 1 &&
          (change === 0 ? `Igual que en ${longMonth(months[0]!)}.` : `${money.short(Math.abs(change))} ${change > 0 ? 'más' : 'menos'} que en ${longMonth(months[0]!)}.`)}
        {view.xc.length > 0 && ' El filtro de categorías no afecta al patrimonio.'}
      </p>
      <div className="split">
        <ChartOrTable
          id="patrimonio"
          view={view}
          zoom={zoom}
          chart={<Chart label="Patrimonio al final de cada mes" option={option} zoom={zoom} />}
          head={['Mes', ...inTable.map((account) => account.name), 'Total']}
          rows={months
            .map((month, index) => [shortMonth(month), ...inTable.map((account) => money.full(account.values[index]!)), money.full(total[index]!)])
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
  const { model, view, money, months } = props;
  const zoom = monthZoom(props, months);
  const theme = useTheme();
  const ages = useMemo(() => months.map((month) => model.ageOfMoney[month] ?? null), [model, months]);
  const option = useMemo(() => ageOption(months, ages, theme, money), [months, ages, theme, money]);
  const last = ages.findLast((age) => age !== null);
  if (last === undefined) return null;
  return (
    <section className="card age">
      <h2>¿Cuánto tarda mi dinero en gastarse?</h2>
      <ChartOrTable
        id="edad"
        view={view}
        zoom={zoom}
        chart={<Chart label="Edad del dinero de cada mes, en días" option={option} zoom={zoom} />}
        head={['Mes', 'Días']}
        rows={months.map((month, index) => [shortMonth(month), ages[index] === null ? 'Sin dato' : String(ages[index])]).reverse()}
      >
        <p className="muted">
          Unos <b>{plural(last!, 'día', 'días')}</b> desde que entra hasta que sale, según YNAB. Cuantos más, más margen tienes.
          {(view.xa.length > 0 || view.xc.length > 0) && ' Los filtros no le afectan.'}
        </p>
      </ChartOrTable>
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
