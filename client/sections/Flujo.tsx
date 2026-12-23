import { useMemo, useState } from 'react';

import { NONE, ROOT, breakdown, byClassAmount, classNameOf, moneyPath, monthFlow, rowsBy, savingsRate, spendingIn, sum, toggle } from '../calc.ts';
import type { Flow, TableRow } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { IN_POINTS, compareSlots } from '../compare.ts';
import { CompareHint } from '../CompareLayer.tsx';
import { inPeriodText, percent, slotShort } from '../format.ts';
import { incomeOption, pathChart, rateOption } from '../options.ts';
import type { Level } from '../detail.ts';
import { Card, ChartOrTable, CutNote, Title, markOf, openLevel } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { monthSlots, monthsIn } from '../period.ts';
import type { Slot } from '../period.ts';
import { Arrow } from '../pieces.tsx';
import { colorOf, useMedium, useNarrow, useTheme } from '../theme.ts';
import { isOpen, openDetail } from '../useView.ts';
import { Aside, Cell, datesOf } from './Gastos.tsx';
import { IncomeKey, compareNet, flowLevel, flowMark } from './Resumen.tsx';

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
  const mark = useMemo(() => markOf(view, slots, flowMark), [view.det, view.dr, slots]);
  const savedMark = useMemo(() => markOf(view, months, ({ kind }) => (kind === 'net' ? '' : null)), [view.det, view.dr, months]);
  const pairs = useMemo(() => incomeOption(slots, flow, mark, theme, money), [slots, flow, mark, theme, money]);
  const saved = useMemo(() => rateOption(months, monthly, overall, savedMark, theme, money), [months, monthly, overall, savedMark, theme, money]);
  const comparePairs = useMemo(() => compareNet(slots, flow, model.today, money), [slots, flow, model, money]);
  // Como en el dibujo, que se corta en -100 %.
  const compareSaved = useMemo(
    () => compareSlots(months, monthly, IN_POINTS, { today: model.today, grows: true, heights: monthly.map((rate) => rate && Math.max(-1, rate)) }),
    [months, monthly, model],
  );

  return (
    <>
      <Title
        note={
          <>
            {capital(inPeriodText(period))}: {money.short(income)} de ingresos y {money.short(spending)} de gasto.{' '}
            {income >= spending ? `Quedan ${money.short(income - spending)}.` : `Faltan ${money.short(spending - income)}.`}
            <CutNote slots={slots} />
          </>
        }
      >
        {income <= 0
          ? 'No hay ingresos en este periodo'
          : spending > income
            ? 'Has gastado más de lo que has ingresado'
            : `Has gastado el ${percent(spending / income)} de lo que has ingresado`}
      </Title>

      <div className="cards">
        <Card title="¿Gasto menos de lo que gano?">
          <ChartOrTable
            id="ingresos"
            view={view}
            chart={
              <Chart
                label={`Ingresos y gastos de cada ${byDay ? 'día' : 'mes'}`}
                option={pairs}
                compare={comparePairs}
                onClick={({ index, series }) => openDetail([flowLevel(series)], datesOf(slots[index]!))}
              />
            }
            head={[byDay ? 'Día' : 'Mes', 'Ingresos', 'Gastos', 'Resultado']}
            rows={slots.map((slot, index) => [slotShort(slot), money.full(flow.income[index]!), money.full(flow.spending[index]!), money.full(flow.net[index]!)]).reverse()}
          >
            <IncomeKey />
            <p className="muted"><CompareHint compare={comparePairs} byDay={byDay} /></p>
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
              chart={
                <Chart
                  label="Parte de los ingresos que no se gasta cada mes"
                  option={saved}
                  compare={compareSaved}
                  onClick={({ index }) => openDetail([{ kind: 'net', id: '' }], datesOf(months[index]!))}
                />
              }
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
  const small = useNarrow();
  const medium = useMedium();
  const path = useMemo(() => moneyPath(model, inside), [model, inside]);
  // Con varios orígenes hay una columna más, que necesita más sitio.
  const narrow = path.from.length > 1 ? medium : small;
  const colors = useMemo(() => {
    const { series } = breakdown(model, inside, ROOT, 'group', monthsIn(period), 0, model.groups.length + 1);
    return new Map(series.map((item) => [item.id, colorOf(theme, item.color)]));
  }, [model, inside, period, theme]);
  const isGroup = (id: string): boolean => model.groups.some((group) => group.id === id);
  const levelOf = (id: string): Level => (isGroup(id) ? { kind: 'group', id } : { kind: id === 'income' ? 'in' : 'net', id: '' });
  const { level, scope } = openLevel(view);
  const chosen = scope !== null || level === null ? '' : level.kind === 'group' ? `to:${level.id}` : level.kind === 'class' ? `class:${level.id}` : level.kind === 'in' ? 'from:income' : '';
  const { option, height } = useMemo(() => pathChart(path, colors, chosen, narrow, theme, money), [path, colors, chosen, narrow, theme, money]);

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
                label="Recorrido del dinero, de los ingresos a las clases y a los grupos de gasto"
                option={option}
                height={height}
                onClick={({ data }) => {
                  // Un tramo abre lo que hay al final; los que juntan los ingresos, su origen.
                  const [, side, id] = /^(\w+):(.*)$/.exec((data?.source?.startsWith('from:') && data.target === 'hub:' ? data.source : data?.target) ?? data?.name ?? '')!;
                  openDetail([side === 'class' ? { kind: 'class', id: id! } : levelOf(id!)]);
                }}
              />
            }
            head={['Destino', ...(path.to.some((item) => item.klass) ? ['Clase'] : []), 'Importe', 'Parte']}
            rows={path.to.map((item) => [
              <Cell level={levelOf(item.id)}>{item.name}</Cell>,
              ...(path.to.some((other) => other.klass) ? [item.klass ?? ''] : []),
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
  const cells = (values: number[], level: Level | null) => (
    <>
      <td>{complete > 0 && money.short(Math.round(sum(values.filter((_, index) => isComplete(slots[index]!))) / complete))}</td>
      <td>{money.short(sum(values))}</td>
      {values.map((value, index) => (
        <td key={index}>
          {value === 0 || level === null ? (
            money.short(value)
          ) : (
            <button type="button" className="cell" aria-expanded={isOpen(view, [level], datesOf(slots[index]!))} onClick={() => openDetail([level], datesOf(slots[index]!))}>
              {money.short(value)}
            </button>
          )}
        </td>
      ))}
    </>
  );
  const line = (row: TableRow, level: Level, key: string) => (
    <tr key={key} className="inner">
      <th scope="row">{row.name}</th>
      {cells(row.values, level)}
    </tr>
  );
  const opener = (id: string, name: string) => (
    <th scope="row">
      <button type="button" className="row-toggle" aria-expanded={open.includes(id)} onClick={() => setOpen(toggle(open, id))}>
        <Arrow turned={open.includes(id)} /> {name}
      </button>
    </th>
  );
  const groupLines = (group: (typeof rows.spending)[number]) => [
    <tr key={group.id}>
      {opener(group.id, group.name)}
      {cells(group.values, { kind: 'group', id: group.id })}
    </tr>,
    ...(open.includes(group.id) ? group.inner.map((row) => line(row, group.id === NONE ? { kind: 'group', id: NONE } : { kind: 'category', id: row.id }, `${group.id} ${row.id}`)) : []),
  ];
  // El detalle de una clase solo tiene lo que cuenta como gasto.
  const groups = (list: typeof rows.spending, isAside = false) =>
    byClassAmount(model, list, (group) => sum(group.values)).flatMap((part) => [
      ...(part.name === '' ? [] : [
        <tr key={`${isAside} ${part.id}`} className="klass">
          <th scope="row">{part.name}</th>
          {cells(slots.map((_, index) => sum(part.items.map((group) => group.values[index]!))), isAside ? null : { kind: 'class', id: part.id })}
        </tr>,
      ]),
      ...part.items.flatMap(groupLines),
    ]);

  return (
    <section className="card month-table">
      <h2>Mes a mes</h2>
      <p className="muted">
        Pulsa un nombre para desplegarlo y un importe para ver su detalle.{complete < slots.length && ' La media solo cuenta meses completos.'}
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
            <tr className="strong">{opener('in', 'Ingresos')}{cells(rows.totals.income, { kind: 'in', id: '' })}</tr>
            {open.includes('in') && rows.income.map((row) => line(row, { kind: 'payer', id: row.id }, `in ${row.id}`))}
            <tr className="strong"><th scope="row">Gastos</th>{cells(rows.totals.spending, { kind: 'out', id: '' })}</tr>
            {groups(rows.spending)}
            <tr className="strong"><th scope="row">Ahorrado</th>{cells(rows.totals.net, { kind: 'net', id: '' })}</tr>
            {rows.aside.length > 0 && <tr className="strong"><th scope="row">Aparte del gasto</th>{cells(rows.totals.aside, null)}</tr>}
            {groups(rows.aside, true)}
          </tbody>
        </table>
      </div>
    </section>
  );
}
