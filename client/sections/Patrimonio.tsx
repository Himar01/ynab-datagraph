import { useMemo, useState } from 'react';

import type { Settings } from '../../server/settings.ts';
import { tr } from '../../server/language.ts';
import type { OverviewResponse } from '../api.ts';
import { netWorth, totals } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { IN_DAYS, compareSlots, inMoney } from '../compare.ts';
import { CompareHint } from '../CompareLayer.tsx';
import { longDate, longMonth, plural, slotShort } from '../format.ts';
import type { Money } from '../format.ts';
import { ageOption, netWorthOption } from '../options.ts';
import { ChartOrTable, HiddenNote, Rows, Title, WithShare, markOf } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { monthSlots } from '../period.ts';
import { Segmented } from '../pieces.tsx';
import { WORTH_TABS } from '../state.ts';
import type { View } from '../state.ts';
import { useTheme } from '../theme.ts';
import { go, linkTo, openDetail } from '../useView.ts';
import { Cell, datesOf } from './Gastos.tsx';
import { Progreso } from './Progreso.tsx';

const TAB_NAMES: Record<(typeof WORTH_TABS)[number], string> = { '': tr('Cuentas', 'Accounts'), cat: tr('Categorías', 'Categories') };

export const worthTabs = (view: View) =>
  WORTH_TABS.map((tab) => ({ name: TAB_NAMES[tab], href: linkTo(view, { v: '', off: [], tab }), current: view.tab === tab }));

const ACCOUNT_TYPES: Record<string, string> = {
  checking: tr('Corriente', 'Checking'),
  savings: tr('Ahorro', 'Savings'),
  cash: tr('Efectivo', 'Cash'),
  creditCard: tr('Tarjeta de crédito', 'Credit card'),
  lineOfCredit: tr('Línea de crédito', 'Line of credit'),
  otherAsset: tr('Activo', 'Asset'),
  otherLiability: tr('Deuda', 'Debt'),
  mortgage: tr('Hipoteca', 'Mortgage'),
  autoLoan: tr('Préstamo de coche', 'Car loan'),
  studentLoan: tr('Préstamo de estudios', 'Student loan'),
  personalLoan: tr('Préstamo personal', 'Personal loan'),
  medicalDebt: tr('Deuda médica', 'Medical debt'),
  otherDebt: tr('Otra deuda', 'Other debt'),
};

interface Props extends SectionProps {
  overview: OverviewResponse;
  onSave: (settings: Settings) => Promise<string | null>;
}

export const Patrimonio = (props: Props) => (props.view.tab === 'cat' ? <Progreso {...props} /> : <Cuentas {...props} />);

function Cuentas(props: Props) {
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
  const mark = useMemo(() => markOf(view, slots, ({ kind }) => (kind === 'worth' ? '' : null)), [view.det, view.dr, slots]);
  const option = useMemo(() => netWorthOption(slots, visible, total, split, mark, theme, money), [slots, visible, total, split, mark, theme, money]);
  const compare = useMemo(() => compareSlots(slots, total, inMoney(money, 1), { today: model.today, columns: split }), [slots, total, split, model, money]);

  const last = (account: { values: number[] }): number => account.values.at(-1)!;
  const change = total.at(-1)! - total[0]!;
  const since = byDay ? `${tr('el', 'on')} ${longDate(slots[0]!.id)}` : `${tr('en', 'in')} ${longMonth(slots[0]!.id)}`;
  const empty = accounts.filter((account) => last(account) === 0).length;
  // Primero lo que se tiene y después lo que se debe, cada uno de mayor a menor.
  const listed = accounts
    .filter((account) => showEmpty || last(account) !== 0)
    .sort((a, b) => Number(last(a) < 0) - Number(last(b) < 0) || Math.abs(last(b)) - Math.abs(last(a)));
  const firstOwed = listed.findIndex((account) => last(account) < 0);
  const amounts = visible.map(last);
  const inTable = visible.filter((account) => account.values.some((value) => value !== 0));

  return (
    <>
      <Title
        note={
          <>
            {slots.length > 1 && (change === 0 ? `${tr('Igual que', 'Same as')} ${since}.` : `${money.short(Math.abs(change))} ${change > 0 ? tr('más que', 'more than') : tr('menos que', 'less than')} ${since}.`)}
            {view.xc.length > 0 && tr(' El filtro de categorías no afecta al patrimonio.', ' The category filter does not affect net worth.')}
          </>
        }
      >
        {slots.at(-1)!.to >= model.today ? tr('Tienes', 'You have') : tr('Tenías', 'You had')} {money.short(total.at(-1)!)}
      </Title>
      <div className="controls">
        <Segmented
          label={tr('Mostrar', 'Show')}
          options={[{ value: '', text: 'Total' }, { value: 'split', text: tr('Tengo y debo', 'Own and owe') }]}
          value={split ? 'split' : ''}
          onChange={(v) => go({ v })}
        />
      </div>
      <div className="split">
        <ChartOrTable
          id="patrimonio"
          view={view}
          chart={
            <Chart
              label={tr(`Patrimonio al final de cada ${byDay ? 'día' : 'mes'}`, `Net worth at the end of each ${byDay ? 'day' : 'month'}`)}
              option={option}
              compare={compare}
              onClick={({ index }) => openDetail([{ kind: 'worth', id: '' }], datesOf(slots[index]!))}
            />
          }
          head={[byDay ? tr('Día', 'Day') : tr('Mes', 'Month'), ...inTable.map((account) => account.name), 'Total']}
          rows={slots
            .map((slot, index) => [slotShort(slot), ...inTable.map((account) => money.full(account.values[index]!)), <Cell level={{ kind: 'worth', id: '' }} scope={datesOf(slot)}>{money.full(total[index]!)}</Cell>])
            .reverse()}
        >
          <p className="muted">{tr(`Pulsa un ${byDay ? 'día' : 'mes'} para ver qué había en cada cuenta.`, `Select a ${byDay ? 'day' : 'month'} to see what was in each account.`)} <CompareHint compare={compare} byDay={byDay} /></p>
        </ChartOrTable>
        <div>
          <h2>{tr('¿Dónde está mi dinero?', 'Where is my money?')}</h2>
          <Rows
            view={view}
            off={view.off}
            items={listed.map((account, index) => ({
              id: account.id,
              name: account.name,
              heading: firstOwed < 0 ? undefined : index === firstOwed ? tr('Lo que debes', 'What you owe') : index === 0 ? tr('Lo que tienes', 'What you own') : undefined,
              note: `${ACCOUNT_TYPES[account.type] ?? account.type}${account.onBudget ? '' : tr(', fuera del presupuesto', ', off budget')}`,
              color: last(account) < 0 ? 'var(--bad)' : theme.series[0]!,
              amount: last(account),
              level: { kind: 'account', id: account.id },
              value: view.off.includes(account.id) ? money.short(last(account)) : <WithShare amount={last(account)} amounts={amounts} money={money} />,
            }))}
          />
          <HiddenNote amounts={accounts.map((account) => ({ id: account.id, amount: last(account) }))} off={view.off} money={money} />
          {empty > 0 && (
            <button type="button" className="link more" onClick={() => setShowEmpty(!showEmpty)}>
              {showEmpty ? tr('Ocultar las cuentas a cero', 'Hide the accounts at zero') : tr(`Ver ${plural(empty, 'cuenta a cero', 'cuentas a cero')}`, `Show ${plural(empty, 'account at zero', 'accounts at zero')}`)}
            </button>
          )}
        </div>
      </div>
      <AgeOfMoney {...props} />
      {overview.firstDate && overview.lastDate && (
        <p className="muted foot">
          {accountProblems(overview, money).length === 0 && tr('Los saldos de YNAB coinciden con la suma de sus transacciones. ', 'The YNAB balances match the sum of their transactions. ')}
          {plural(overview.transactions, tr('transacción', 'transaction'), tr('transacciones', 'transactions'))}, {tr('del', 'from')} {longDate(overview.firstDate)} {tr('al', 'to')} {longDate(overview.lastDate)}.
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
  const compare = useMemo(() => compareSlots(slots, ages, IN_DAYS, { today: model.today }), [slots, ages, model]);
  const last = ages.findLast((age) => age !== null);
  if (last === undefined) return null;
  const note = (
    <p className="muted">
      {tr('Unos', 'About')} <b>{plural(last!, tr('día', 'day'), tr('días', 'days'))}</b> {tr('desde que entra hasta que sale, según YNAB. Cuantos más, más margen tienes.', 'from the moment it comes in until it goes out, according to YNAB. The more, the more room you have.')}
      {(view.xa.length > 0 || view.xc.length > 0) && tr(' Los filtros no le afectan.', ' Filters do not affect it.')}
    </p>
  );
  return (
    <section className="card age">
      <h2>{tr('¿Cuánto tarda mi dinero en gastarse?', 'How long does my money last?')}</h2>
      {slots.length === 1 ? (
        note
      ) : (
        <ChartOrTable
          id="edad"
          view={view}
          chart={<Chart label={tr('Edad del dinero de cada mes, en días', 'Age of money of each month, in days')} option={option} compare={compare} />}
          head={[tr('Mes', 'Month'), tr('Días', 'Days')]}
          rows={slots.map((slot, index) => [slotShort(slot), ages[index] === null ? tr('Sin dato', 'No data') : String(ages[index])]).reverse()}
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
    .map((account) => {
      const gap = money.full(Math.abs(account.balance - account.computedBalance));
      return tr(`${account.name} no cuadra con YNAB: hay ${gap} de diferencia.`, `${account.name} does not match YNAB: there is a difference of ${gap}.`);
    });
  if (overview.brokenSplits > 0) problems.push(tr(`Transacciones divididas que no suman su total: ${overview.brokenSplits}.`, `Split transactions that do not add up to their total: ${overview.brokenSplits}.`));
  return problems;
}
