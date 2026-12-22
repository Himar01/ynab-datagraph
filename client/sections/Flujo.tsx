import { useMemo, useState } from 'react';

import { ROOT, breakdown, moneyPath, monthFlow, rowsBy, savingsRate, spendingIn, sum, toggle } from '../calc.ts';
import type { Flow, TableRow } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { inPeriodText, percent, slotShort } from '../format.ts';
import { incomeOption, pathOption, rateOption } from '../options.ts';
import { Card, ChartOrTable, CutNote, groupPath } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { monthSlots, monthsIn } from '../period.ts';
import type { Slot } from '../period.ts';
import { Arrow } from '../pieces.tsx';
import { LOCAL, samePeriodAs, withPeriod } from '../state.ts';
import type { View } from '../state.ts';
import { colorOf, useNarrow, useTheme } from '../theme.ts';
import { go, linkTo } from '../useView.ts';
import { Aside } from './Gastos.tsx';
import { IncomeKey, movementsIn } from './Resumen.tsx';

const idsOf = (slots: Slot[]): string[] => slots.map((slot) => slot.id);

export function Flujo(props: SectionProps) {
  const { model, view, money, inside, period, slots } = props;
  const theme = useTheme();
  const byDay = slots[0]!.id.length === 10;
  const flow = useMemo(() => monthFlow(inside, idsOf(slots)), [inside, slots]);
  const income = sum(flow.income);
  const spending = sum(flow.spending);
  const overall = savingsRate(income, spending);
  // Lo ahorrado se mide por meses: en un día suelto no dice nada.
  const months = useMemo(() => monthSlots(period), [period]);
  const monthly = useMemo(() => {
    const { income: earned, spending: spent } = monthFlow(inside, idsOf(months));
    return earned.map((amount, index) => savingsRate(amount, spent[index]!));
  }, [inside, months]);
  const pairs = useMemo(() => incomeOption(slots, flow, theme, money), [slots, flow, theme, money]);
  const saved = useMemo(() => rateOption(months, monthly, overall, theme, money), [months, monthly, overall, theme, money]);

  return (
    <>
      <h1>
        {income <= 0
          ? 'No hay ingresos en este periodo'
          : spending > income
            ? 'Has gastado más de lo que has ingresado'
            : `Has gastado el ${percent(spending / income)} de lo que has ingresado`}
      </h1>
      <p className="muted lead-small">
        {capital(inPeriodText(period))}: {money.short(income)} de ingresos y {money.short(spending)} de gasto.{' '}
        {income >= spending ? `Quedan ${money.short(income - spending)}.` : `Faltan ${money.short(spending - income)}.`}
        <CutNote slots={slots} />
      </p>

      <div className="cards">
        <Card title="¿Gasto menos de lo que gano?">
          <ChartOrTable
            id="ingresos"
            view={view}
            chart={
              <Chart
                label={`Ingresos y gastos de cada ${byDay ? 'día' : 'mes'}`}
                option={pairs}
                onClick={({ dataIndex, seriesId }) => go(movementsIn(model, slots[dataIndex]!, seriesId))}
              />
            }
            head={[byDay ? 'Día' : 'Mes', 'Ingresos', 'Gastos', 'Resultado']}
            rows={slots.map((slot, index) => [slotShort(slot), money.full(flow.income[index]!), money.full(flow.spending[index]!), money.full(flow.net[index]!)]).reverse()}
          >
            <IncomeKey />
          </ChartOrTable>
        </Card>
        <Card title="¿Cuánto consigo ahorrar?">
          {months.length === 1 ? (
            <p>
              {overall === null ? 'Sin ingresos en estas fechas no se puede calcular.' : <><b>{percent(overall)}</b> de lo ingresado. Con más de un mes elegido se ve cómo cambia.</>}
            </p>
          ) : (
            <ChartOrTable
              id="ahorro"
              view={view}
              chart={<Chart label="Parte de los ingresos que no se gasta cada mes" option={saved} />}
              head={['Mes', 'Ahorrado']}
              rows={months.map((slot, index) => [slotShort(slot), monthly[index] === null ? 'Sin ingresos' : percent(monthly[index]!)]).reverse()}
            >
              <p className="muted">Parte de los ingresos que no se gasta.{overall !== null && ` En todo el periodo: ${percent(overall)}, la línea discontinua.`}</p>
            </ChartOrTable>
          )}
        </Card>
        <MoneyPath {...props} />
        <Aside {...props} />
      </div>
      <MonthTable {...props} />
    </>
  );
}

const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

function MoneyPath({ model, view, money, inside, period }: SectionProps) {
  const theme = useTheme();
  const narrow = useNarrow();
  const path = useMemo(() => moneyPath(model, inside), [model, inside]);
  const colors = useMemo(() => {
    const { series } = breakdown(model, inside, ROOT, 'group', monthsIn(period), 0, model.groups.length + 1);
    return new Map([
      ...series.map((item) => [item.id, colorOf(theme, item.color)] as const),
      ['income', theme.series[2]!] as const,
      ['left', theme.series[2]!] as const,
    ]);
  }, [model, inside, period, theme]);
  const option = useMemo(() => pathOption(path, colors, narrow, theme, money), [path, colors, narrow, theme, money]);
  const groupView = (id: string): Partial<View> => ({ ...LOCAL, ...samePeriodAs(view), s: 'gastos', ...groupPath(id) });
  const isGroup = (id: string): boolean => model.groups.some((group) => group.id === id);

  return (
    <div className="wide-card">
      <Card title="¿A dónde va cada euro?">
        {path.total === 0 ? (
          <p>No hay movimientos en este periodo.</p>
        ) : (
          <ChartOrTable
            id="recorrido"
            view={view}
            chart={
              <Chart
                label="Recorrido del dinero, de los ingresos a los grupos de gasto"
                option={option}
                height={Math.max(300, path.to.length * 62)}
                onClick={({ data }) => {
                  const { name, target } = typeof data === 'object' && data ? data : {};
                  const group = (target ?? name ?? '').replace('to:', '');
                  if (isGroup(group)) go(groupView(group));
                }}
              />
            }
            head={['Destino', 'Importe', 'Parte']}
            rows={path.to.map((item) => [
              isGroup(item.id) ? <a href={linkTo(view, groupView(item.id))}>{item.name}</a> : item.name,
              money.full(item.amount),
              percent(item.amount / path.total),
            ])}
          >
            <p className="muted">
              Sale de: {path.from.map((item) => `${item.name.toLowerCase()} (${money.short(item.amount)})`).join(' y ')}.
            </p>
          </ChartOrTable>
        )}
      </Card>
    </div>
  );
}

// Tabla mensual desplegable (FLU-4).
function MonthTable({ model, view, money, inside, period }: SectionProps) {
  const [open, setOpen] = useState<string[]>([]);
  const slots = useMemo(() => monthSlots(period), [period]);
  const rows = useMemo(() => {
    const months = idsOf(slots);
    const incoming = inside.filter((flow) => flow.isIncome);
    const outgoing = spendingIn(inside, ROOT);
    const byGroup = (list: Flow[]) =>
      rowsBy(list, months, (flow) => [flow.groupId, model.groups.find((group) => group.id === flow.groupId)!.short]).map((group) => ({
        ...group,
        inner: rowsBy(list.filter((flow) => flow.groupId === group.id), months, (flow) => [flow.categoryId, flow.categoryName]),
      }));
    return {
      income: rowsBy(incoming, months, (flow) => [flow.payeeId, flow.payeeName]),
      spending: byGroup(outgoing),
      aside: byGroup(inside.filter((flow) => flow.isAside)),
      totals: monthFlow(inside, months),
    };
  }, [model, inside, slots]);

  // Los meses sin terminar o cortados no entran en la media.
  const isComplete = (slot: Slot): boolean => !slot.cut && slot.to < model.today;
  const complete = slots.filter(isComplete).length;
  const cells = (values: number[], href?: Partial<View>) => (
    <>
      <td>{complete > 0 && money.short(Math.round(sum(values.filter((_, index) => isComplete(slots[index]!))) / complete))}</td>
      <td>{money.short(sum(values))}</td>
      {values.map((value, index) => (
        <td key={index}>
          {href && value !== 0 ? <a href={linkTo(view, { ...LOCAL, ...withPeriod(slots[index]!, model.span), s: 'movimientos', ...href })}>{money.short(value)}</a> : money.short(value)}
        </td>
      ))}
    </>
  );
  const line = (row: TableRow, href: Partial<View>, key: string) => (
    <tr key={key} className="inner">
      <th scope="row">{row.name}</th>
      {cells(row.values, href)}
    </tr>
  );
  const opener = (id: string, name: string) => (
    <th scope="row">
      <button type="button" className="row-toggle" aria-expanded={open.includes(id)} onClick={() => setOpen(toggle(open, id))}>
        <Arrow turned={open.includes(id)} /> {name}
      </button>
    </th>
  );
  const groups = (list: typeof rows.spending) =>
    list.flatMap((group) => [
      <tr key={group.id}>
        {opener(group.id, group.name)}
        {cells(group.values, groupPath(group.id))}
      </tr>,
      ...(open.includes(group.id) ? group.inner.map((row) => line(row, { g: group.id, c: row.id }, `${group.id} ${row.id}`)) : []),
    ]);

  return (
    <section className="card month-table">
      <h2>Mes a mes</h2>
      <p className="muted">
        Pulsa un nombre para desplegarlo y un importe para ver sus movimientos.{complete < slots.length && ' La media solo cuenta meses completos.'}
      </p>
      <div className="table" tabIndex={0} role="region" aria-label="Ingresos y gastos mes a mes">
        <table>
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Concepto</span></th>
              <th scope="col">Media</th>
              <th scope="col">Total</th>
              {slots.map((slot) => <th key={slot.id} scope="col">{slotShort(slot)}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="strong">{opener('in', 'Ingresos')}{cells(rows.totals.income, { k: 'in' })}</tr>
            {open.includes('in') && rows.income.map((row) => line(row, { k: 'in', p: row.id }, `in ${row.id}`))}
            <tr className="strong"><th scope="row">Gastos</th>{cells(rows.totals.spending, { k: 'out' })}</tr>
            {groups(rows.spending)}
            <tr className="strong"><th scope="row">Ahorrado</th>{cells(rows.totals.net)}</tr>
            {rows.aside.length > 0 && <tr className="strong"><th scope="row">Aparte del gasto</th>{cells(rows.totals.aside)}</tr>}
            {groups(rows.aside)}
          </tbody>
        </table>
      </div>
    </section>
  );
}
