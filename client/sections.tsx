import { useMemo, useState } from 'react';

import type { OverviewResponse } from './api.ts';
import { OTHER, breakdown, monthSummary, movements, nameOf, netWorth, signed, spendingIn, sum, sumByMonth, totals } from './calc.ts';
import type { By, Flow, Path, Span } from './calc.ts';
import { Chart } from './Chart.tsx';
import { longDate, longMonth, monthName, percent, shortDate, shortMonth } from './format.ts';
import type { Zoom } from './gestures.ts';
import { netWorthOption, paceOption, spendingOption } from './options.ts';
import { ChartOrTable, Legend, Segmented, lengthOf, monthZoom, rangeText } from './parts.tsx';
import type { Context } from './parts.tsx';
import { LOCAL } from './state.ts';
import type { View } from './state.ts';
import { colorOf, useTheme } from './theme.ts';
import { go, linkTo } from './useView.ts';

export interface SectionProps extends Context {
  // Ya filtrados por cuenta y categoría.
  flows: Flow[];
  months: string[];
}

const pathOf = (view: View): Path => ({ group: view.g, category: view.c, payee: view.p });

const plural = (count: number, one: string, many: string): string => `${count.toLocaleString('es-ES')} ${count === 1 ? one : many}`;

// ---------- Resumen ----------

export function Resumen({ model, view, money, month, flows }: SectionProps) {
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

      <div className="figures">
        <Figure name="Gastado" value={money.short(spending)} href={linkTo(view, { ...LOCAL, s: 'gastos' })}>
          {difference !== null && (
            <>
              <Change amount={difference} money={money} good={difference <= 0} /> frente a lo habitual
            </>
          )}
        </Figure>
        <Figure name="Ingresado" value={money.short(income)} href={linkTo(view, { ...LOCAL, s: 'movimientos', n: 1, k: 'in' })}>
          {summary.averageIncome !== null && `Media mensual: ${money.short(summary.averageIncome)}`}
        </Figure>
        <Figure name="Ahorrado" value={money.short(income - spending)}>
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
    </>
  );
}

function Figure({ name, value, href, children }: { name: string; value: string; href?: string; children: React.ReactNode }) {
  const content = (
    <>
      <span className="muted">{name}</span>
      <strong>{value}</strong>
      <span className="muted">{children}</span>
    </>
  );
  return href ? <a href={href}>{content}</a> : <div>{content}</div>;
}

// El signo y la flecha dicen lo mismo que el color (CAL-5).
function Change({ amount, money, good }: { amount: number; money: Context['money']; good: boolean }) {
  return (
    <span className={good ? 'good' : 'bad'}>
      <span aria-hidden="true">{amount > 0 ? '▲' : amount < 0 ? '▼' : '='}</span> {money.short(Math.abs(amount))}
      <span className="sr-only">{amount > 0 ? ' más' : amount < 0 ? ' menos' : ''}</span>
    </span>
  );
}

// ---------- Gastos ----------

const BY_NAMES: Record<By, string> = { group: 'Grupos', category: 'Categorías', payee: 'Beneficiarios' };

export function Gastos(props: SectionProps) {
  const { model, view, money, flows, months } = props;
  const zoom = monthZoom(props, months);
  const theme = useTheme();
  const path = { ...pathOf(view), payee: '' };
  const choices: By[] = view.c !== '' ? ['payee'] : view.g !== '' ? ['category', 'payee'] : ['group', 'category', 'payee'];
  const by = choices.find((choice) => choice === view.by) ?? choices[0]!;

  const { series, empty } = useMemo(
    () => breakdown(model, flows, path, by, months, view.o),
    [model, flows, view.g, view.c, by, months, view.o],
  );
  const visible = useMemo(() => series.filter((item) => !view.off.includes(item.id)), [series, view.off]);
  const option = useMemo(() => spendingOption(months, visible, theme, money), [months, visible, theme, money]);
  const inPath = useMemo(() => sumByMonth(spendingIn(flows, path), months), [flows, view.g, view.c, months]);

  // El mes en curso no ha terminado: no entra en la media.
  const complete = inPath.filter((_, index) => months[index] !== model.current);
  const place = view.c !== '' ? nameOf(model, 'category', view.c) : view.g !== '' ? nameOf(model, 'group', view.g) : null;

  // Los enlaces a movimientos llevan el periodo que se está viendo, para que la suma sea la misma.
  const length = lengthOf(view);
  const reset = { by: '', o: 0, off: [] } as const;
  const enter = (id: string): Partial<View> => {
    if (id === OTHER) return { o: view.o + 1, by: view.by, off: [] };
    // Lo que no tiene categoría es a la vez grupo y categoría: se salta un nivel que no aporta nada.
    if (by === 'group') return { ...reset, g: id, c: model.categories.some((item) => item.id === id) ? id : '' };
    if (by === 'category') return { ...reset, g: groupOf(id), c: id };
    return { ...reset, s: 'movimientos', p: id, n: length };
  };
  const groupOf = (category: string): string => model.categories.find((item) => item.id === category)?.groupId ?? '';
  const movementsOf = (id: string, month: string): Partial<View> => ({
    ...enter(id),
    s: 'movimientos',
    m: month === model.current ? '' : month,
    n: 1,
    z: '',
  });

  return (
    <>
      <h1>
        {place ? `${place}: ` : 'Gastas '}
        {complete.length > 0 ? `${money.short(Math.round(sum(complete) / complete.length))} al mes` : money.short(sum(inPath))}
      </h1>
      <p className="muted lead-small">
        {complete.length > 0 && `${complete.length === 1 ? 'En el único mes completo' : `Media de los ${complete.length} meses completos`}. `}
        En total, {money.short(sum(inPath))} ({rangeText(months)}).
      </p>

      <div className="section-head">
        <Trail view={view} model={model} />
        {choices.length > 1 && (
          <Segmented
            label="Desglosar por"
            options={choices.map((value) => ({ value, text: BY_NAMES[value] }))}
            value={by}
            onChange={(value) => go({ by: value === choices[0] ? '' : value, o: 0, off: [] })}
          />
        )}
      </div>

      {series.length === 0 ? (
        <p>No hay gastos con estos filtros.</p>
      ) : (
        <div className="split">
          <ChartOrTable
            id="gasto"
            view={view}
            zoom={zoom}
            chart={
              visible.length === 0 ? (
                <p className="empty">Has quitado todos los elementos. Devuelve alguno desde la lista.</p>
              ) : (
                <Chart
                  label="Barras apiladas con el gasto de cada mes"
                  option={option}
                  zoom={zoom}
                  onClick={({ dataIndex, seriesId }) =>
                    go(by === 'payee' && seriesId !== OTHER ? movementsOf(seriesId, months[dataIndex]!) : enter(seriesId))
                  }
                />
              )
            }
            head={['Mes', ...visible.map((item) => item.name), 'Total']}
            rows={months
              .map((month, index) => [
                shortMonth(month),
                ...visible.map((item) =>
                  item.id === OTHER || item.values[index] === 0 ? (
                    money.full(item.values[index]!)
                  ) : (
                    <a href={linkTo(view, movementsOf(item.id, month))}>{money.full(item.values[index]!)}</a>
                  ),
                ),
                money.full(sum(visible.map((item) => item.values[index]!))),
              ])
              .reverse()}
          >
            <p className="muted">
              <span className="with-mouse">Pulsa una barra para entrar. Rueda para acercar o alejar; arrastra para moverte.</span>
              <span className="with-touch">Toca para ver el importe y pellizca para acercar. Para entrar, usa la flecha de la lista.</span>
            </p>
          </ChartOrTable>
          <div>
            <Legend
              money={money}
              off={view.off}
              items={series.map((item) => ({
                id: item.id,
                name: item.name,
                color: colorOf(theme, item.color),
                amount: item.total,
                href: linkTo(view, enter(item.id)),
                hrefLabel: by === 'payee' && item.id !== OTHER ? `Ver los movimientos de ${item.name}` : `Entrar en ${item.name}`,
              }))}
            />
            {empty > 0 && <p className="muted">{plural(empty, 'elemento sin gasto, oculto.', 'elementos sin gasto, ocultos.')}</p>}
            <p>
              <a href={linkTo(view, { ...reset, s: 'movimientos', k: 'out', n: length })}>Ver los movimientos{place ? ` de ${place}` : ''}</a>
            </p>
          </div>
        </div>
      )}
    </>
  );
}

// Ruta para volver a un nivel anterior (INT-3).
function Trail({ view, model }: { view: View; model: Context['model'] }) {
  const back = { s: 'gastos', p: '', k: '', by: '', o: 0, off: [] } as const;
  const steps = [
    { name: 'Todos los gastos', href: linkTo(view, { ...back, g: '', c: '' }) },
    ...(view.g !== '' ? [{ name: nameOf(model, 'group', view.g), href: linkTo(view, { ...back, c: '' }) }] : []),
    ...(view.c !== '' && view.c !== view.g ? [{ name: nameOf(model, 'category', view.c), href: linkTo(view, back) }] : []),
    ...(view.p !== '' ? [{ name: nameOf(model, 'payee', view.p), href: '' }] : []),
    ...(view.o > 0 && view.s === 'gastos' ? [{ name: 'Otros', href: '' }] : []),
  ];
  const title = model.groups.find((group) => group.id === view.g)?.name;
  return (
    <nav aria-label="Nivel" className="trail">
      <ol>
        {steps.map((step, index) => (
          <li key={index} title={index === 1 ? title : undefined}>
            {index === steps.length - 1 ? <b aria-current="page">{step.name}</b> : <a href={step.href}>{step.name}</a>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

// ---------- Patrimonio ----------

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
  const option = useMemo(() => netWorthOption(months, visible, total, theme, money), [months, visible, total, theme, money]);

  const last = (account: { values: number[] }): number => account.values.at(-1)!;
  const change = total.at(-1)! - total[0]!;
  const empty = accounts.filter((account) => last(account) === 0).length;
  const listed = accounts.filter((account) => showEmpty || last(account) !== 0).sort((a, b) => last(b) - last(a));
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
          <p className="muted">Suma de las cuentas al final de cada mes.</p>
        </ChartOrTable>
        <div>
          <h2>¿Dónde está mi dinero?</h2>
          <Legend
            money={money}
            off={view.off}
            items={listed.map((account) => ({
              id: account.id,
              name: account.name,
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
      {overview.firstDate && overview.lastDate && (
        <p className="muted foot">
          {accountProblems(overview, money).length === 0 && 'Los saldos de YNAB coinciden con la suma de sus transacciones. '}
          {plural(overview.transactions, 'transacción', 'transacciones')}, del {longDate(overview.firstDate)} al {longDate(overview.lastDate)}.
        </p>
      )}
    </>
  );
}

export function accountProblems(overview: OverviewResponse, money: Context['money']): string[] {
  const problems = overview.accounts
    .filter((account) => account.balance !== account.computedBalance)
    .map((account) => `${account.name} no cuadra con YNAB: hay ${money.full(Math.abs(account.balance - account.computedBalance))} de diferencia.`);
  if (overview.brokenSplits > 0) problems.push(`Transacciones divididas que no suman su total: ${overview.brokenSplits}.`);
  return problems;
}

// ---------- Movimientos ----------

const PAGE = 100;

export function Movimientos({ model, view, money, flows, months }: SectionProps) {
  const path = pathOf(view);
  const inPath = view.g + view.c + view.p !== '';
  const { list, total } = useMemo(() => movements(flows, path, view.k, months), [flows, view.g, view.c, view.p, view.k, months]);
  const [shown, setShown] = useState(PAGE);

  return (
    <>
      <h1>Movimientos</h1>
      <div className="section-head">
        {inPath ? (
          <Trail view={view} model={model} />
        ) : (
          <Segmented
            label="Tipo"
            options={[{ value: '', text: 'Todos' }, { value: 'out', text: 'Gastos' }, { value: 'in', text: 'Ingresos' }]}
            value={view.k}
            onChange={(k) => go({ k })}
          />
        )}
      </div>
      <p className="lead-small" role="status">
        <b>{plural(list.length, 'movimiento', 'movimientos')}</b>
        {list.length > 0 && (
          <>
            {' '}
            que suman <b>{money.full(total)}</b>
          </>
        )}{' '}
        <span className="muted">({rangeText(months)})</span>
      </p>
      {list.length > 0 && (
        <table className="movements">
          <thead>
            <tr>
              <th scope="col">Fecha</th>
              <th scope="col">Beneficiario</th>
              <th scope="col">Categoría</th>
              <th scope="col">Cuenta</th>
              <th scope="col">Importe</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, shown).map((flow, index) => (
              <tr key={index}>
                <td>{shortDate(flow.date)}{months.length > 12 && ` ${flow.date.slice(0, 4)}`}</td>
                <td>
                  {flow.payeeName}
                  {flow.memo && <small>{flow.memo}</small>}
                </td>
                <td>{flow.isIncome ? 'Ingreso' : flow.categoryName}</td>
                <td>{flow.accountName}</td>
                <td className={signed(flow) > 0 ? 'amount good' : 'amount'}>
                  {signed(flow) > 0 && '+'}
                  {money.full(signed(flow))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)}>
          Ver más ({(list.length - shown).toLocaleString('es-ES')} restantes)
        </button>
      )}
    </>
  );
}
