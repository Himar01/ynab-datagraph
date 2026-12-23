import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { NONE, ROOT, biggestChanges, breakdown, monthFlow, monthSummary, netWorth, planOf, sum, totals } from '../calc.ts';
import type { MonthFlow } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { comparePace, compareSlots, inMoney } from '../compare.ts';
import type { Level, LevelKind } from '../detail.ts';
import { longMonth, monthName, percent, plural, shortDate, slotShort } from '../format.ts';
import type { Money } from '../format.ts';
import { incomeOption, paceOption } from '../options.ts';
import { Card, Change, ChartOrTable, Rows, WithShare, classRows, markOf, openLevel } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { addMonths, isWhole, lastDay, monthOf, monthSlots, monthsIn, wholeMonths } from '../period.ts';
import type { Period, Slot } from '../period.ts';
import { LOCAL } from '../state.ts';
import type { View } from '../state.ts';
import { colorOf, useTheme } from '../theme.ts';
import { isOpen, linkTo, openDetail } from '../useView.ts';
import { datesOf } from './Gastos.tsx';

export function Resumen(props: SectionProps) {
  const { model, view, money, month, flows, period } = props;
  const theme = useTheme();
  const summary = useMemo(() => monthSummary(model, flows, month), [model, flows, month]);
  const { pace, income, spending, typicalSpending } = summary;
  const ongoing = month === model.current;
  const name = monthName(month);
  const label = ongoing ? 'Este mes' : longMonth(month);
  const day = pace.current.length;

  const size = Math.max(pace.average.length, day);
  // El detalle es del mes que se está viendo, aunque las fechas elegidas sean más.
  const scope = useMemo(() => wholeMonths(month), [month]);
  const mark = useMemo(() => {
    const { level, scope: until } = openLevel(view);
    const day = level?.kind === 'out' && until && monthOf(until.to) === month && !isWhole(until) ? Number(until.to.slice(8)) : 0;
    return day > 0 ? { id: '', slots: [day - 1] } : null;
  }, [view.det, view.dr, month]);
  const option = useMemo(() => paceOption(pace, label, mark, theme, money), [pace, label, mark, theme, money]);
  const compare = useMemo(() => comparePace(pace, name, money), [pace, name, money]);
  const difference = typicalSpending === null ? null : spending - typicalSpending;
  const similar = difference !== null && Math.abs(difference) <= Math.abs(typicalSpending!) * 0.02;

  const headline =
    difference === null
      ? `Gastos de ${name}`
      : similar
        ? ongoing ? 'Vas gastando lo habitual' : `En ${name} gastaste lo habitual`
        : `${ongoing ? 'Vas gastando' : `En ${name} gastaste`} ${difference < 0 ? 'menos' : 'más'} de lo habitual`;

  const worth = useMemo(() => {
    const months = [addMonths(month, -1), month].filter((item) => item >= model.months[0]!);
    return totals(netWorth(model, months.map(lastDay), view.xa), months.length);
  }, [model, month, view.xa]);
  const worthChange = worth.length > 1 ? worth[1]! - worth[0]! : null;
  const averageRate =
    summary.averageIncome !== null && summary.averageIncome > 0
      ? percent((summary.averageIncome - summary.averageSpending!) / summary.averageIncome)
      : null;

  return (
    <>
      <div className="hero">
        <div>
          <h1>{headline}</h1>
          <p className="lead">
            {ongoing ? 'Llevas' : 'Gastaste'} <b>{money.short(spending)}</b> en {name}.
            {typicalSpending !== null &&
              (ongoing ? ` A día ${day} sueles llevar ${money.short(typicalSpending)}.` : ` La media de los meses anteriores es ${money.short(typicalSpending)}.`)}
            {monthsIn(period).length > 1 && ' El Resumen enseña un solo mes: el último de las fechas elegidas.'}
          </p>
        </div>
        <ChartOrTable
          id="ritmo"
          view={view}
          chart={
            <Chart
              label="Gasto acumulado día a día, comparado con lo habitual"
              option={option}
              compare={compare}
              onClick={({ index }) => index < day && openDetail([{ kind: 'out', id: '' }], { from: scope.from, to: `${month}-${String(index + 1).padStart(2, '0')}` })}
            />
          }
          head={['Día', label, 'Lo habitual']}
          rows={Array.from({ length: size }, (_, index) => [
            String(index + 1),
            index < day ? money.full(pace.current[index]!) : '',
            pace.average.length > 0 ? money.full(pace.average[index]!) : '',
          ])}
        >
          <p className="muted">
            Línea continua: {ongoing ? 'este mes' : name}.
            {pace.averageMonths > 0 &&
              ` Discontinua: ${pace.averageMonths === 1 ? 'el mes anterior' : `media de los ${pace.averageMonths} meses anteriores`}.`}
          </p>
        </ChartOrTable>
      </div>

      <Review {...props} />

      <div className="figures">
        <Figure name="Gastado" value={money.short(spending)} kind="out" view={view} scope={scope}>
          {difference !== null && (
            <>
              <Change amount={difference} money={money} good={difference <= 0} /> frente a lo habitual
            </>
          )}
        </Figure>
        <Figure name="Ingresado" value={money.short(income)} kind="in" view={view} scope={scope}>
          {summary.averageIncome !== null && `Media mensual: ${money.short(summary.averageIncome)}`}
        </Figure>
        <Figure name="Ahorrado" value={money.short(income - spending)} kind="net" view={view} scope={scope}>
          {income > 0 ? `${percent((income - spending) / income)} de lo ingresado` : 'Sin ingresos este mes'}
          {averageRate && `, media ${averageRate}`}
        </Figure>
        <Figure name="Patrimonio" value={money.short(worth.at(-1) ?? 0)} kind="worth" view={view} scope={scope}>
          {worthChange !== null && (
            <>
              <Change amount={worthChange} money={money} good={worthChange >= 0} /> en {name}
            </>
          )}
        </Figure>
      </div>

      <div className="cards">
        <TopGroups {...props} />
        <Changes {...props} />
        <LastMonths {...props} />
        {ongoing && <NextPayments {...props} />}
      </div>
    </>
  );
}

function Figure({ name, value, kind, view, scope, children }: { name: string; value: string; kind: LevelKind; view: View; scope: Period; children: ReactNode }) {
  const levels: Level[] = [{ kind, id: '' }];
  return (
    <button type="button" aria-expanded={isOpen(view, levels, scope)} onClick={() => openDetail(levels, scope)}>
      <span className="muted">{name}</span>
      <strong>{value}</strong>
      <span className="muted">{children}</span>
    </button>
  );
}

// Solo aparece si hay algo que revisar (RES-7).
function Review({ model, view, money, month, flows }: SectionProps) {
  const loose = flows.filter((flow) => flow.month === month && !flow.isIncome && flow.categoryId === NONE);
  const over = planOf(model, month, view.xc).over;
  if (loose.length + over.length === 0) return null;
  return (
    <div className="notice review">
      <b>Por revisar</b>
      {loose.length > 0 && (
        <button type="button" className="link" onClick={() => openDetail([{ kind: 'group', id: NONE }], wholeMonths(month))}>
          {plural(loose.length, 'movimiento', 'movimientos')} sin categoría ({money.short(sum(loose.map((flow) => flow.amount)))})
        </button>
      )}
      {over.length > 0 && (
        <a href={linkTo(view, { ...LOCAL, s: 'gastos', tab: 'plan' })}>{plural(over.length, 'categoría excedida', 'categorías excedidas')}</a>
      )}
    </div>
  );
}

const TOP = 6;

function TopGroups({ model, view, money, month, flows }: SectionProps) {
  const theme = useTheme();
  // Todos los grupos caben en un tramo: así ninguno queda escondido en «Otros».
  const series = useMemo(() => breakdown(model, flows, ROOT, 'group', [month], 0, model.groups.length + 1).series, [model, flows, month]);
  const amounts = series.map((item) => item.total);
  const spent = series.filter((item) => item.total > 0);
  const [top, left] = [spent.slice(0, TOP), spent.slice(TOP)];
  return (
    <Card title="¿En qué se me va?" note="Pulsa un grupo para ver su detalle.">
      {top.length === 0 ? (
        <p>Sin gastos este mes.</p>
      ) : (
        <>
          <Rows
            view={view}
            items={classRows(
              model,
              top.map((item) => ({
                id: item.id,
                name: item.name,
                amount: item.total,
                color: colorOf(theme, item.color),
                level: { kind: 'group', id: item.id },
                scope: wholeMonths(month),
                value: <WithShare amount={item.total} amounts={amounts} money={money} />,
              })),
              money.short,
              { all: spent.map((item) => ({ id: item.id, amount: item.total })) },
            )}
          />
          {left.length > 0 && (
            <p className="muted">
              Y {plural(left.length, 'grupo más', 'grupos más')}, con {money.short(sum(left.map((item) => item.total)))}.
            </p>
          )}
        </>
      )}
    </Card>
  );
}

function Changes({ model, view, money, month, flows }: SectionProps) {
  const changes = useMemo(() => biggestChanges(model, flows, month, TOP), [model, flows, month]);
  const day = Number(model.today.slice(8, 10));
  return (
    <Card
      title="¿Qué ha cambiado?"
      note={`Frente a la media de los meses anteriores${month === model.current ? `, hasta el día ${day}` : ''}.`}
    >
      {changes.length === 0 ? (
        <p>Todavía no hay meses anteriores con los que comparar.</p>
      ) : (
        <Rows
          diverging
          view={view}
          items={changes.map((item) => ({
            id: item.id,
            name: item.name,
            // Un gasto anual no es una subida inesperada: se dice si el año pasado también lo hubo.
            note: `${money.short(item.now)}, media ${money.short(item.before)}${
              item.change > 0 && item.lastYear > item.before ? `. En ${longMonth(addMonths(month, -12))}: ${money.short(item.lastYear)}` : ''
            }`,
            amount: item.change,
            color: item.change > 0 ? 'var(--bad)' : 'var(--good)',
            level: { kind: 'category', id: item.id },
            scope: wholeMonths(month),
            value: <Change amount={item.change} money={money} good={item.change <= 0} />,
          }))}
        />
      )}
    </Card>
  );
}

// Meses que se enseñan en el Resumen.
const RECENT = 6;

function LastMonths({ model, view, money, month, flows }: SectionProps) {
  const theme = useTheme();
  const slots = useMemo(() => monthSlots(wholeMonths([addMonths(month, 1 - RECENT), model.months[0]!].sort()[1]!, month)), [model, month]);
  const flow = useMemo(() => monthFlow(flows, slots.map((slot) => slot.id)), [flows, slots]);
  const mark = useMemo(() => markOf(view, slots, flowMark), [view.det, view.dr, slots]);
  const option = useMemo(() => incomeOption(slots, flow, mark, theme, money), [slots, flow, mark, theme, money]);
  const compare = useMemo(() => compareNet(slots, flow, model.today, money), [slots, flow, model, money]);
  return (
    <Card title="¿Gasto menos de lo que gano?">
      <ChartOrTable
        id="meses"
        view={view}
        chart={<Chart label="Ingresos y gastos de los últimos meses" option={option} compare={compare} onClick={({ index, series }) => openDetail([flowLevel(series)], datesOf(slots[index]!))} />}
        head={['Mes', 'Ingresos', 'Gastos', 'Resultado']}
        rows={slots.map((slot, index) => [slotShort(slot), money.full(flow.income[index]!), money.full(flow.spending[index]!), money.full(flow.net[index]!)]).reverse()}
      >
        <IncomeKey />
      </ChartOrTable>
    </Card>
  );
}

// Lo que se abre al pulsar una barra de ingresos o de gastos, o la columna entera, y al revés.
export const flowLevel = (series: string): Level => ({ kind: series === 'in' || series === 'out' ? series : 'net', id: '' });
export const flowMark = ({ kind }: Level): string | null => (kind === 'net' ? '' : kind === 'in' || kind === 'out' ? kind : null);

// Al arrastrar se compara el resultado, que es la línea del gráfico.
export const compareNet = (slots: Slot[], flow: MonthFlow, today: string, money: Money) =>
  compareSlots(slots, flow.net, inMoney(money, 1), { today, what: 'Lo que te queda', grows: true, columns: true });

export const IncomeKey = () => {
  const theme = useTheme();
  return (
    <p className="muted key">
      <span><i style={{ background: theme.series[2] }} /> Ingresos</span>
      <span><i style={{ background: theme.series[1] }} /> Gastos</span>
      <span><i className="line" /> Resultado</span>
    </p>
  );
};

function NextPayments({ model, view, money }: SectionProps) {
  const [all, setAll] = useState(false);
  const list = model.upcoming.filter((item) => !view.xa.includes(item.accountId));
  const total = (sign: 1 | -1): number => sum(list.map((item) => item.amount * sign).filter((amount) => amount > 0));
  const shown = all ? list : list.slice(0, TOP + 1);
  return (
    <Card
      title="¿Qué tengo que pagar?"
      note={
        list.length > 0 && (
          <>
            Próximos 30 días: <b>{money.short(total(-1))}</b> en pagos{total(1) > 0 && ` y ${money.short(total(1))} en ingresos`}.
          </>
        )
      }
    >
      {list.length === 0 && <p>No hay nada programado en YNAB para los próximos 30 días.</p>}
      <ul className="payments">
        {shown.map((item, index) => (
          <li key={index}>
            <span className="muted">{shortDate(item.date)}</span>
            <span>
              {item.payee}
              {item.category && <small>{item.category}</small>}
            </span>
            <span className={item.amount > 0 ? 'amount good' : 'amount'}>{item.amount > 0 ? `+${money.full(item.amount)}` : money.full(0 - item.amount)}</span>
          </li>
        ))}
      </ul>
      {list.length > shown.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Ver los {list.length}
        </button>
      )}
    </Card>
  );
}
