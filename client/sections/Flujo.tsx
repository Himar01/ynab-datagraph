import { useMemo, useState } from 'react';

import { ROOT, breakdown, moneyPath, monthFlow, rowsBy, savingsRate, spendingIn, sum, toggle } from '../calc.ts';
import type { Flow, TableRow } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { percent, shortMonth } from '../format.ts';
import { incomeOption, pathOption, rateOption } from '../options.ts';
import { Arrow, Card, ChartOrTable, groupPath, monthZoom, rangeText } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { LOCAL } from '../state.ts';
import type { View } from '../state.ts';
import { colorOf, useNarrow, useTheme } from '../theme.ts';
import { go, linkTo } from '../useView.ts';
import { Aside } from './Gastos.tsx';
import { IncomeKey, monthOf } from './Resumen.tsx';

export function Flujo(props: SectionProps) {
  const { model, view, money, flows, months } = props;
  const theme = useTheme();
  const zoom = monthZoom(props, months);
  const flow = useMemo(() => monthFlow(flows, months), [flows, months]);
  const income = sum(flow.income);
  const spending = sum(flow.spending);
  const overall = savingsRate(income, spending);
  const rates = useMemo(() => months.map((_, index) => savingsRate(flow.income[index]!, flow.spending[index]!)), [flow, months]);
  const pairs = useMemo(() => incomeOption(months, flow, theme, money), [months, flow, theme, money]);
  const saved = useMemo(() => rateOption(months, rates, overall, theme, money), [months, rates, overall, theme, money]);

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
        En el periodo de {rangeText(months)}: {money.short(income)} de ingresos y {money.short(spending)} de gasto.{' '}
        {income >= spending ? `Quedan ${money.short(income - spending)}.` : `Faltan ${money.short(spending - income)}.`}
      </p>

      <div className="cards">
        <Card title="¿Gasto menos de lo que gano?">
          <ChartOrTable
            id="ingresos"
            view={view}
            zoom={zoom}
            chart={
              <Chart
                label="Ingresos y gastos de cada mes"
                option={pairs}
                zoom={zoom}
                onClick={({ dataIndex, seriesId }) => go(monthOf(model.current, months[dataIndex]!, seriesId))}
              />
            }
            head={['Mes', 'Ingresos', 'Gastos', 'Resultado']}
            rows={months.map((month, index) => [shortMonth(month), money.full(flow.income[index]!), money.full(flow.spending[index]!), money.full(flow.net[index]!)]).reverse()}
          >
            <IncomeKey />
          </ChartOrTable>
        </Card>
        <Card title="¿Cuánto consigo ahorrar?">
          <ChartOrTable
            id="ahorro"
            view={view}
            zoom={zoom}
            chart={<Chart label="Parte de los ingresos que no se gasta cada mes" option={saved} zoom={zoom} />}
            head={['Mes', 'Ahorrado']}
            rows={months.map((month, index) => [shortMonth(month), rates[index] === null ? 'Sin ingresos' : percent(rates[index]!)]).reverse()}
          >
            <p className="muted">Parte de los ingresos que no se gasta.{overall !== null && ` En todo el periodo: ${percent(overall)}, la línea discontinua.`}</p>
          </ChartOrTable>
        </Card>
        <MoneyPath {...props} />
        <Aside {...props} />
      </div>
      <MonthTable {...props} />
    </>
  );
}

function MoneyPath({ model, view, money, flows, months }: SectionProps) {
  const theme = useTheme();
  const narrow = useNarrow();
  const path = useMemo(() => moneyPath(model, flows, months), [model, flows, months]);
  const colors = useMemo(() => {
    const { series } = breakdown(model, flows, ROOT, 'group', months, 0, model.groups.length + 1);
    return new Map([
      ...series.map((item) => [item.id, colorOf(theme, item.color)] as const),
      ['income', theme.series[2]!] as const,
      ['left', theme.series[2]!] as const,
    ]);
  }, [model, flows, months, theme]);
  const option = useMemo(() => pathOption(path, colors, narrow, theme, money), [path, colors, narrow, theme, money]);
  // Evolución es la pestaña que conserva el mismo tramo de meses, también con zoom.
  const groupView = (id: string): Partial<View> => ({ ...LOCAL, s: 'gastos', tab: 'evo', z: view.z, ...groupPath(id) });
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
function MonthTable({ model, view, money, flows, months }: SectionProps) {
  const [open, setOpen] = useState<string[]>([]);
  const rows = useMemo(() => {
    const incoming = flows.filter((flow) => flow.isIncome);
    const outgoing = spendingIn(flows, ROOT);
    const byGroup = (list: Flow[]) =>
      rowsBy(list, months, (flow) => [flow.groupId, model.groups.find((group) => group.id === flow.groupId)!.short]).map((group) => ({
        ...group,
        inner: rowsBy(list.filter((flow) => flow.groupId === group.id), months, (flow) => [flow.categoryId, flow.categoryName]),
      }));
    return {
      income: rowsBy(incoming, months, (flow) => [flow.payeeId, flow.payeeName]),
      spending: byGroup(outgoing),
      aside: byGroup(flows.filter((flow) => flow.isAside)),
      totals: monthFlow(flows, months),
    };
  }, [model, flows, months]);

  // El mes en curso no ha terminado: no entra en la media.
  const complete = months.filter((month) => month !== model.current).length;
  const cells = (values: number[], href?: (month: string) => Partial<View>) => (
    <>
      <td>{complete > 0 && money.short(Math.round(sum(values.filter((_, index) => months[index] !== model.current)) / complete))}</td>
      <td>{money.short(sum(values))}</td>
      {values.map((value, index) => (
        <td key={index}>
          {href && value !== 0 ? <a href={linkTo(view, { ...href(months[index]!), m: months[index] === model.current ? '' : months[index]! })}>{money.short(value)}</a> : money.short(value)}
        </td>
      ))}
    </>
  );
  const toMovements = { ...LOCAL, s: 'movimientos', n: 1 } as const;
  const line = (row: TableRow, href: Partial<View>, key: string) => (
    <tr key={key} className="inner">
      <th scope="row">{row.name}</th>
      {cells(row.values, () => ({ ...toMovements, ...href }))}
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
        {cells(group.values, () => ({ ...toMovements, ...groupPath(group.id) }))}
      </tr>,
      ...(open.includes(group.id) ? group.inner.map((row) => line(row, { g: group.id, c: row.id }, `${group.id} ${row.id}`)) : []),
    ]);

  return (
    <section className="card month-table">
      <h2>Mes a mes</h2>
      <p className="muted">
        Pulsa un nombre para desplegarlo y un importe para ver sus movimientos.{complete < months.length && ' La media no cuenta el mes en curso.'}
      </p>
      <div className="table" tabIndex={0} role="region" aria-label="Ingresos y gastos mes a mes">
        <table>
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Concepto</span></th>
              <th scope="col">Media</th>
              <th scope="col">Total</th>
              {months.map((month) => <th key={month} scope="col">{shortMonth(month)}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="strong">{opener('in', 'Ingresos')}{cells(rows.totals.income, () => ({ ...toMovements, k: 'in' }))}</tr>
            {open.includes('in') && rows.income.map((row) => line(row, { k: 'in', p: row.id }, `in ${row.id}`))}
            <tr className="strong"><th scope="row">Gastos</th>{cells(rows.totals.spending, () => ({ ...toMovements, k: 'out' }))}</tr>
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
