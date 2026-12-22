import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { NONE, ROOT, biggestChanges, breakdown, monthBefore, monthFlow, monthSummary, netWorth, planOf, shareOf, sum, totals } from '../calc.ts';
import type { Span } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { longMonth, monthName, percent, shortDate, shortMonth } from '../format.ts';
import type { Zoom } from '../gestures.ts';
import { incomeOption, paceOption } from '../options.ts';
import { Bars, Card, Change, ChartOrTable, groupPath, plural } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { LOCAL } from '../state.ts';
import type { View } from '../state.ts';
import { colorOf, useTheme } from '../theme.ts';
import { go, linkTo } from '../useView.ts';

export function Resumen(props: SectionProps) {
  const { model, view, money, month, flows } = props;
  const theme = useTheme();
  const summary = useMemo(() => monthSummary(model, flows, month), [model, flows, month]);
  const { pace, income, spending, typicalSpending } = summary;
  const ongoing = month === model.current;
  const name = monthName(month);
  const label = ongoing ? 'Este mes' : longMonth(month);
  const day = pace.current.length;

  // Aquí el zoom solo recorta los días que se ven; las cifras siguen siendo las del mes.
  const [zoomed, setZoomed] = useState<{ month: string; span: Span } | null>(null);
  const size = Math.max(pace.average.length, day);
  const active = zoomed?.month === month && zoomed.span.to < size ? zoomed.span : null;
  const days = useMemo(() => active ?? { from: 0, to: size - 1 }, [active, size]);
  const zoom: Zoom = {
    size,
    span: days,
    min: Math.min(3, size),
    focus: day - 1,
    zoomed: active !== null,
    onChange: (span) => setZoomed(span.to - span.from + 1 === size ? null : { month, span }),
    onReset: () => setZoomed(null),
  };
  const option = useMemo(() => paceOption(pace, days, label, theme, money), [pace, days, label, theme, money]);
  const difference = typicalSpending === null ? null : spending - typicalSpending;
  const similar = difference !== null && Math.abs(difference) <= Math.abs(typicalSpending!) * 0.02;

  const headline =
    difference === null
      ? `Gastos de ${name}`
      : similar
        ? ongoing ? 'Vas gastando lo habitual' : `En ${name} gastaste lo habitual`
        : `${ongoing ? 'Vas gastando' : `En ${name} gastaste`} ${difference < 0 ? 'menos' : 'más'} de lo habitual`;

  const worth = useMemo(() => {
    const position = model.months.indexOf(month);
    const months = model.months.slice(Math.max(0, position - 1), position + 1);
    return totals(netWorth(model, months, view.xa), months.length);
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
          </p>
        </div>
        <ChartOrTable
          id="ritmo"
          view={view}
          zoom={zoom}
          chart={<Chart label="Gasto acumulado día a día, comparado con lo habitual" option={option} zoom={zoom} />}
          head={['Día', label, 'Lo habitual']}
          rows={Array.from({ length: size }, (_, index) => [
            String(index + 1),
            index < day ? money.full(pace.current[index]!) : '',
            pace.average.length > 0 ? money.full(pace.average[index]!) : '',
          ]).slice(days.from, days.to + 1)}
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
        <Figure name="Gastado" value={money.short(spending)} href={linkTo(view, { ...LOCAL, s: 'gastos', n: 1 })}>
          {difference !== null && (
            <>
              <Change amount={difference} money={money} good={difference <= 0} /> frente a lo habitual
            </>
          )}
        </Figure>
        <Figure name="Ingresado" value={money.short(income)} href={linkTo(view, { ...LOCAL, s: 'movimientos', n: 1, k: 'in' })}>
          {summary.averageIncome !== null && `Media mensual: ${money.short(summary.averageIncome)}`}
        </Figure>
        <Figure name="Ahorrado" value={money.short(income - spending)} href={linkTo(view, { ...LOCAL, s: 'flujo' })}>
          {income > 0 ? `${percent((income - spending) / income)} de lo ingresado` : 'Sin ingresos este mes'}
          {averageRate && `, media ${averageRate}`}
        </Figure>
        <Figure name="Patrimonio" value={money.short(worth.at(-1) ?? 0)} href={linkTo(view, { ...LOCAL, s: 'patrimonio' })}>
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

function Figure({ name, value, href, children }: { name: string; value: string; href: string; children: ReactNode }) {
  return (
    <a href={href}>
      <span className="muted">{name}</span>
      <strong>{value}</strong>
      <span className="muted">{children}</span>
    </a>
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
        <a href={linkTo(view, { ...LOCAL, s: 'movimientos', n: 1, ...groupPath(NONE) })}>
          {plural(loose.length, 'movimiento', 'movimientos')} sin categoría ({money.short(sum(loose.map((flow) => flow.amount)))})
        </a>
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
  const top = series.filter((item) => item.total > 0).sort((a, b) => b.total - a.total).slice(0, TOP);
  return (
    <Card title="¿En qué se me va?" note="Pulsa un grupo para ver sus categorías.">
      {top.length === 0 ? (
        <p>Sin gastos este mes.</p>
      ) : (
        <Bars
          items={top.map((item) => ({
            id: item.id,
            name: item.name,
            amount: item.total,
            color: colorOf(theme, item.color),
            href: linkTo(view, { ...LOCAL, s: 'gastos', n: 1, ...groupPath(item.id) }),
            value: (
              <>
                {money.short(item.total)} <small>{percent(shareOf(item.total, amounts) ?? 0)}</small>
              </>
            ),
          }))}
        />
      )}
    </Card>
  );
}

function Changes({ model, view, money, month, flows }: SectionProps) {
  const changes = useMemo(() => biggestChanges(model, flows, month, TOP), [model, flows, month]);
  const day = Number(model.today.slice(8, 10));
  const groupOf = (id: string): string => model.categories.find((category) => category.id === id)!.groupId;
  return (
    <Card
      title="¿Qué ha cambiado?"
      note={`Frente a la media de los meses anteriores${month === model.current ? `, hasta el día ${day}` : ''}.`}
    >
      {changes.length === 0 ? (
        <p>Todavía no hay meses anteriores con los que comparar.</p>
      ) : (
        <Bars
          diverging
          items={changes.map((item) => ({
            id: item.id,
            name: item.name,
            // Un gasto anual no es una subida inesperada: se dice si el año pasado también lo hubo.
            note: `${money.short(item.now)}, media ${money.short(item.before)}${
              item.change > 0 && item.lastYear > item.before ? `. En ${longMonth(monthBefore(month, 12))}: ${money.short(item.lastYear)}` : ''
            }`,
            amount: item.change,
            color: item.change > 0 ? 'var(--bad)' : 'var(--good)',
            href: linkTo(view, { ...LOCAL, s: 'gastos', tab: 'evo', g: groupOf(item.id), c: item.id }),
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
  const months = useMemo(() => model.months.slice(Math.max(0, model.months.indexOf(month) + 1 - RECENT), model.months.indexOf(month) + 1), [model, month]);
  const flow = useMemo(() => monthFlow(flows, months), [flows, months]);
  const option = useMemo(() => incomeOption(months, flow, theme, money), [months, flow, theme, money]);
  return (
    <Card title="¿Gasto menos de lo que gano?">
      <ChartOrTable
        id="meses"
        view={view}
        chart={<Chart label="Ingresos y gastos de los últimos meses" option={option} onClick={({ dataIndex, seriesId }) => go(monthOf(model.current, months[dataIndex]!, seriesId))} />}
        head={['Mes', 'Ingresos', 'Gastos', 'Resultado']}
        rows={months.map((item, index) => [shortMonth(item), money.full(flow.income[index]!), money.full(flow.spending[index]!), money.full(flow.net[index]!)]).reverse()}
      >
        <IncomeKey />
      </ChartOrTable>
    </Card>
  );
}

// Movimientos de un mes, al pulsar una barra de ingresos o de gastos.
export const monthOf = (current: string, month: string, kind: string): Partial<View> => ({
  ...LOCAL, s: 'movimientos', m: month === current ? '' : month, n: 1, k: kind === 'in' ? 'in' : 'out',
});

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
