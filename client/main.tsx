import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { getCharts, getDetail, getOverview, requestSync } from './api.ts';
import type { Breakdown, Charts, Filters, Flow, OverviewResponse, Series } from './api.ts';
import { Chart } from './Chart.tsx';
import { capitalize, longDate, longMonth, moneyFormat, shortDate, shortMonth } from './format.ts';
import type { Money } from './format.ts';
import { netWorthOption, paceOption, seriesColor, spendingOption } from './options.ts';
import { useTheme } from './theme.ts';

const CONNECTION_ERROR = 'No se ha podido conectar con la app. Comprueba que sigue en marcha.';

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

interface Selection {
  month: string;
  series: Series;
}

function App() {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [charts, setCharts] = useState<Charts | null>(null);
  const [filters, setFilters] = useState<Filters>({ months: '12', group: '', by: 'group' });
  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const loadOverview = useCallback(async () => {
    const data = await getOverview();
    setOverview(data);
    return data;
  }, []);

  useEffect(() => {
    loadOverview().catch(() => setError(CONNECTION_ERROR));
  }, [loadOverview]);

  // El servidor puede estar sincronizando al abrir la página: se espera a que termine.
  useEffect(() => {
    if (!overview?.sync.running) return;
    const timer = setTimeout(() => {
      loadOverview().then((data) => !data.sync.running && setVersion((value) => value + 1), () => setError(CONNECTION_ERROR));
    }, 1500);
    return () => clearTimeout(timer);
  }, [overview, loadOverview]);

  useEffect(() => {
    let current = true;
    getCharts(filters).then(
      (data) => current && setCharts(data),
      () => current && setError(CONNECTION_ERROR),
    );
    return () => {
      current = false;
    };
  }, [filters, version]);

  const money = useMemo(() => moneyFormat(overview?.currency ?? null), [overview?.currency?.iso_code]);

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      const before = overview?.sync.syncedAt;
      await requestSync();
      const data = await loadOverview();
      // El servidor deja pasar 30 segundos entre sincronizaciones.
      const unchanged = data.sync.syncedAt === before && !data.sync.error;
      setNotice(unchanged ? 'Los datos ya son recientes. Espera 30 segundos para volver a actualizar.' : null);
      setVersion((value) => value + 1);
    } catch {
      setError(CONNECTION_ERROR);
    } finally {
      setBusy(false);
    }
  }

  function changeFilters(change: Partial<Filters>) {
    setSelection(null);
    setFilters({ ...filters, ...change });
  }

  const problem = error ?? overview?.sync.error;
  return (
    <main>
      <header>
        <div>
          <h1>{overview?.planName ?? 'YNAB Datagraph'}</h1>
          <p className="muted" role="status">
            {notice ?? syncText(overview)}
          </p>
        </div>
        <button type="button" onClick={refresh} disabled={busy}>
          {busy ? 'Actualizando…' : 'Actualizar'}
        </button>
      </header>

      {overview?.mode === 'demo' && <p className="notice">Estás viendo datos ficticios. No hay ninguna cuenta de YNAB conectada.</p>}
      {overview?.connected === false && (
        <p className="notice">
          La app no está conectada a YNAB. <a href="/oauth/start">Autorizar acceso de solo lectura</a>
        </p>
      )}
      {problem && (
        <p className="notice error" role="alert">
          {problem}
        </p>
      )}

      {overview?.sync.syncedAt && charts && (
        <>
          <Summary charts={charts} money={money} />
          <FilterRow filters={filters} groups={charts.groups} onChange={changeFilters} />
          <Spending charts={charts} money={money} filters={filters} onSelect={setSelection} />
          {selection && <Detail filters={filters} selection={selection} version={version} money={money} onClose={() => setSelection(null)} />}
          <PaceCard charts={charts} money={money} filters={filters} />
          <NetWorth charts={charts} money={money} />
          <Accounts overview={overview} money={money} />
        </>
      )}
    </main>
  );
}

function syncText(overview: OverviewResponse | null): string {
  if (overview === null) return 'Cargando…';
  if (overview.sync.running) return 'Sincronizando…';
  if (overview.sync.syncedAt === null) return 'Todavía no se ha sincronizado';
  const when = new Date(overview.sync.syncedAt).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
  return `Actualizado: ${when}`;
}

function Summary({ charts, money }: { charts: Charts; money: Money }) {
  const { income, spending, averageIncome, averageSpending, typicalSpendingToDate, averageMonths } = charts.summary;
  const rate = (earned: number | null, spent: number | null) =>
    earned === null || spent === null || earned <= 0
      ? null
      : ((earned - spent) / earned).toLocaleString('es-ES', { style: 'percent', maximumFractionDigits: 0 });
  const day = Number(charts.today.slice(8, 10));
  const difference = typicalSpendingToDate === null ? null : spending - typicalSpendingToDate;
  const averageRate = rate(averageIncome, averageSpending);

  return (
    <section>
      <h2>{capitalize(longMonth(charts.today.slice(0, 7)))}, hasta el día {day}</h2>
      <dl className="tiles">
        <div>
          <dt>Gastos</dt>
          <dd>{money.short(spending)}</dd>
          <dd className="muted">
            {difference !== null && `${money.short(Math.abs(difference))} ${difference > 0 ? 'más' : 'menos'} de lo habitual a día ${day}`}
          </dd>
        </div>
        <div>
          <dt>Ingresos</dt>
          <dd>{money.short(income)}</dd>
          <dd className="muted">{averageIncome !== null && `Media mensual: ${money.short(averageIncome)}`}</dd>
        </div>
        <div>
          <dt>Tasa de ahorro</dt>
          <dd>{rate(income, spending) ?? 'Sin ingresos'}</dd>
          <dd className="muted">{averageRate !== null && `Media en meses completos: ${averageRate}`}</dd>
        </div>
      </dl>
      {averageMonths > 0 && (
        <p className="muted">
          {averageMonths === 1 ? 'Comparado con el mes anterior.' : `Comparado con los ${averageMonths} meses anteriores.`}
        </p>
      )}
    </section>
  );
}

function FilterRow({ filters, groups, onChange }: { filters: Filters; groups: Charts['groups']; onChange: (change: Partial<Filters>) => void }) {
  return (
    <form className="filters" onSubmit={(event) => event.preventDefault()}>
      <label>
        Periodo
        <select value={filters.months} onChange={(event) => onChange({ months: event.target.value })}>
          <option value="6">Últimos 6 meses</option>
          <option value="12">Últimos 12 meses</option>
          <option value="24">Últimos 24 meses</option>
          <option value="all">Todo</option>
        </select>
      </label>
      <label>
        Grupo de gasto
        <select
          value={filters.group}
          onChange={(event) => {
            const group = event.target.value;
            onChange({ group, by: group !== '' && filters.by === 'group' ? 'category' : filters.by });
          }}
        >
          <option value="">Todos</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Desglosar por
        <select value={filters.by} onChange={(event) => onChange({ by: event.target.value as Breakdown })}>
          {filters.group === '' && <option value="group">Grupo</option>}
          <option value="category">Categoría</option>
          <option value="payee">Beneficiario</option>
        </select>
      </label>
    </form>
  );
}

function groupLabel(charts: Charts, filters: Filters): string {
  const group = charts.groups.find((item) => item.id === filters.group);
  return group ? `: ${group.name}` : '';
}

interface SpendingProps {
  charts: Charts;
  money: Money;
  filters: Filters;
  onSelect: (selection: Selection) => void;
}

function Spending({ charts, money, filters, onSelect }: SpendingProps) {
  const theme = useTheme();
  const option = useMemo(() => spendingOption(charts, theme, money), [charts, theme, money]);
  const { series, total } = charts.spending;
  return (
    <section className="card">
      <h2>Gasto por mes{groupLabel(charts, filters)}</h2>
      <p className="muted">Pulsa en una barra para ver sus movimientos.</p>
      <ul className="legend">
        {series.map((item, index) => (
          <li key={item.id}>
            <i style={{ background: seriesColor(theme, item, index) }} />
            {item.name}
          </li>
        ))}
      </ul>
      <Chart
        label="Barras apiladas con el gasto de cada mes. Los mismos datos están en la tabla siguiente."
        option={option}
        onClick={({ dataIndex, seriesId }) => {
          const item = series.find((candidate) => candidate.id === seriesId);
          if (item) onSelect({ month: charts.months[dataIndex]!, series: item });
        }}
      />
      <DataTable
        head={['Mes', ...series.map((item) => item.name), 'Total']}
        rows={charts.months
          .map((month, index) => [
            shortMonth(month),
            ...series.map((item) => (
              <button type="button" className="link" onClick={() => onSelect({ month, series: item })}>
                {money.full(item.values[index]!)}
              </button>
            )),
            money.full(total[index]!),
          ])
          .reverse()}
      />
    </section>
  );
}

function Detail({ filters, selection, version, money, onClose }: { filters: Filters; selection: Selection; version: number; money: Money; onClose: () => void }) {
  const [flows, setFlows] = useState<Flow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    setFailed(false);
    getDetail(filters, selection.month, selection.series.id).then(
      (data) => current && setFlows(data),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [filters, selection, version]);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [selection]);

  useEffect(() => {
    if (flows) heading.current?.closest('section')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [flows]);

  return (
    <section className="card">
      <div className="card-head">
        <h2 ref={heading} tabIndex={-1}>
          {selection.series.name}, {longMonth(selection.month)}
        </h2>
        <button type="button" className="secondary" onClick={onClose}>
          Cerrar
        </button>
      </div>
      {failed && <p className="error">{CONNECTION_ERROR}</p>}
      {flows && (
        <ul className="rows">
          {flows.map((flow, index) => (
            <li key={index}>
              <div>
                <div>{flow.payeeName}</div>
                <div className="muted">
                  {[shortDate(flow.date), flow.categoryName, flow.account, flow.memo].filter(Boolean).join(' · ')}
                </div>
              </div>
              <span className="amount">{money.full(flow.amount)}</span>
            </li>
          ))}
          <li className="sum">
            <span>{flows.length === 0 ? 'Sin movimientos este mes' : 'Total'}</span>
            <span className="amount">{money.full(flows.reduce((sum, flow) => sum + flow.amount, 0))}</span>
          </li>
        </ul>
      )}
    </section>
  );
}

function PaceCard({ charts, money, filters }: { charts: Charts; money: Money; filters: Filters }) {
  const theme = useTheme();
  const option = useMemo(() => paceOption(charts, theme, money), [charts, theme, money]);
  const { current, average, averageMonths } = charts.pace;
  return (
    <section className="card">
      <h2>Ritmo de gasto de este mes{groupLabel(charts, filters)}</h2>
      {averageMonths > 0 && (
        <p className="muted">
          Gasto acumulado día a día. Lo habitual es la media de {averageMonths === 1 ? 'el mes anterior' : `los ${averageMonths} meses anteriores`}.
        </p>
      )}
      <ul className="legend">
        <li>
          <i className="line" style={{ background: theme.series[0] }} />
          Este mes
        </li>
        {averageMonths > 0 && (
          <li>
            <i className="line dashed" style={{ color: theme.muted }} />
            Lo habitual
          </li>
        )}
      </ul>
      <Chart label="Líneas con el gasto acumulado de este mes y el habitual. Los mismos datos están en la tabla siguiente." option={option} />
      <DataTable
        head={['Día', 'Este mes', 'Lo habitual']}
        rows={Array.from({ length: Math.max(average.length, current.length) }, (_, index) => [
          String(index + 1),
          index < current.length ? money.full(current[index]!) : '',
          average.length > 0 ? money.full(average[index]!) : '',
        ])}
      />
    </section>
  );
}

function NetWorth({ charts, money }: { charts: Charts; money: Money }) {
  const theme = useTheme();
  const option = useMemo(() => netWorthOption(charts, theme, money), [charts, theme, money]);
  const { accounts, total } = charts.netWorth;
  return (
    <section className="card">
      <h2>Patrimonio neto</h2>
      <p className="figure">{money.full(total.at(-1) ?? 0)}</p>
      <p className="muted">Suma de todas las cuentas al final de cada mes.</p>
      <Chart label="Línea con el patrimonio neto de cada mes. Los mismos datos están en la tabla siguiente." option={option} />
      <DataTable
        head={['Mes', ...accounts.map((account) => account.name), 'Total']}
        rows={charts.months
          .map((month, index) => [shortMonth(month), ...accounts.map((account) => money.full(account.values[index]!)), money.full(total[index]!)])
          .reverse()}
      />
    </section>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <details>
      <summary>Ver tabla</summary>
      <div className="table">
        <table>
          <thead>
            <tr>
              {head.map((title, index) => (
                <th key={index} scope="col">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, line) => (
              <tr key={line}>
                {row.map((cell, index) => (index === 0 ? <th key={index} scope="row">{cell}</th> : <td key={index}>{cell}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Accounts({ overview, money }: { overview: OverviewResponse; money: Money }) {
  const problems = overview.accounts
    .filter((account) => account.balance !== account.computedBalance)
    .map((account) => `${account.name} no cuadra: hay ${money.full(Math.abs(account.balance - account.computedBalance))} de diferencia.`);
  if (overview.brokenSplits > 0) problems.push(`Transacciones divididas que no suman su total: ${overview.brokenSplits}.`);

  return (
    <section className="card">
      <h2>Cuentas</h2>
      <ul className="rows">
        {overview.accounts
          .filter((account) => !account.closed)
          .map((account) => (
            <li key={account.id}>
              <div>
                <div>{account.name}</div>
                <div className="muted">
                  {ACCOUNT_TYPES[account.type] ?? account.type}
                  {!account.onBudget && ', fuera del presupuesto'}
                </div>
              </div>
              <span className={account.balance < 0 ? 'amount negative' : 'amount'}>{money.full(account.balance)}</span>
            </li>
          ))}
      </ul>
      <p className={problems.length > 0 ? 'check error' : 'check'}>
        {problems.length > 0 ? problems.join(' ') : 'Los saldos coinciden con la suma de las transacciones.'}
      </p>
      {overview.firstDate && overview.lastDate && (
        <p className="muted">
          {overview.transactions.toLocaleString('es-ES')} transacciones, del {longDate(overview.firstDate)} al {longDate(overview.lastDate)}.
        </p>
      )}
    </section>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
