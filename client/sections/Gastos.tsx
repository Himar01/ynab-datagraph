import { useEffect, useMemo, useRef } from 'react';

import {
  OTHER, asideGroups, breakdown, classesOf, compareMonths, dailySpending, lastComparableDay, monthBefore, nameOf, planOf, shareOf, spendingIn,
  sum, sumByMonth, usedShare,
} from '../calc.ts';
import type { By, Flow, PlanRow } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { longMonth, monthName, percent, shortMonth } from '../format.ts';
import type { Money } from '../format.ts';
import { donutOption, mosaicOption, spendingOption } from '../options.ts';
import type { Slice } from '../options.ts';
import { BY_NAMES, Bars, Card, Change, ChartOrTable, Legend, Segmented, Select, Trail, enter, groupPath, lengthOf, monthZoom, pathOf, plural, rangeText } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { LOCAL } from '../state.ts';
import type { Tab, View } from '../state.ts';
import { colorOf, useTheme } from '../theme.ts';
import { go, linkTo } from '../useView.ts';
import { MovementTable } from './Movimientos.tsx';

const TAB_NAMES: Record<Tab, string> = { '': 'Distribución', evo: 'Evolución', comp: 'Comparar', cal: 'Calendario', plan: 'Plan' };

export function Gastos(props: SectionProps) {
  const { view } = props;
  const Panel = { '': Distribution, evo: Evolution, comp: Comparison, cal: Calendar, plan: Plan }[view.tab];
  return <Panel {...props} />;
}

function Tabs({ view }: { view: View }) {
  // El nivel y el desglose se conservan al cambiar de pestaña; lo quitado con la leyenda, no.
  const change = { z: '', v: '', d: 0, o: 0, off: [] } as const;
  const bar = useRef<HTMLElement>(null);
  // En el móvil no caben todas: la elegida queda a la vista.
  useEffect(() => {
    const [box, current] = [bar.current!, bar.current!.querySelector<HTMLElement>('[aria-current]')!];
    box.scrollLeft = current.offsetLeft - box.offsetLeft - (box.clientWidth - current.offsetWidth) / 2;
  }, []);
  return (
    <nav ref={bar} className="tabs" aria-label="Formas de ver los gastos">
      {(Object.keys(TAB_NAMES) as Tab[]).map((tab) => (
        <a key={tab} href={linkTo(view, { ...change, tab })} aria-current={view.tab === tab ? 'page' : undefined}>
          {TAB_NAMES[tab]}
        </a>
      ))}
    </nav>
  );
}

function useLevel({ model, view }: SectionProps) {
  // La primera opción es la de partida.
  const choices: By[] =
    view.c !== ''
      ? ['payee']
      : view.g !== ''
        ? ['category', 'payee']
        : view.l === '' && classesOf(model).length > 0
          ? ['group', 'class', 'category', 'payee']
          : ['group', 'category', 'payee'];
  const by = choices.find((choice) => choice === view.by) ?? choices[0]!;
  const path = useMemo(() => ({ ...pathOf(view), payee: '' }), [view.l, view.g, view.c]);
  const place =
    view.c !== '' ? nameOf(model, 'category', view.c) : view.g !== '' ? nameOf(model, 'group', view.g) : view.l !== '' ? nameOf(model, 'class', view.l) : null;
  return { choices, by, path, place };
}

const BySelect = ({ choices, by }: { choices: By[]; by: By }) =>
  choices.length > 1 && (
    <Select
      label="Ver por"
      value={by}
      options={choices.map((value) => ({ value, text: BY_NAMES[value] }))}
      onChange={(value) => go({ by: value === choices[0] ? '' : value, o: 0, off: [] })}
    />
  );

const NOTHING_LEFT = <p className="empty">Has quitado todos los elementos. Devuelve alguno desde la lista.</p>;

// ---------- Distribución ----------

// En las barras y en el mosaico cada elemento lleva su nombre: caben más que colores hay en la paleta.
const NAMED_ITEMS = 20;

function Distribution(props: SectionProps) {
  const { model, view, money, flows, months } = props;
  const theme = useTheme();
  const { choices, by, path, place } = useLevel(props);
  const form = view.v === 'donut' || view.v === 'map' ? view.v : '';
  const { series, empty } = useMemo(
    () => breakdown(model, flows, path, by, months, view.o, form === 'donut' ? undefined : NAMED_ITEMS),
    [model, flows, path, by, months, view.o, form],
  );
  const total = useMemo(() => sum(sumByMonth(spendingIn(flows, path), months)), [flows, path, months]);
  // «Otros» va siempre al final.
  const ordered = [...series].sort((a, b) => Number(a.id === OTHER) - Number(b.id === OTHER) || b.total - a.total);
  const items = ordered.filter((item) => item.total > 0);
  const inFavor = ordered.filter((item) => item.total < 0);
  const visible = useMemo(() => items.filter((item) => !view.off.includes(item.id)), [series, view.off]);
  const option = useMemo(() => {
    const slices: Slice[] = visible.map((item) => ({ id: item.id, name: item.name, color: item.color, amount: item.total }));
    return form === 'map' ? mosaicOption(slices, theme, money) : donutOption(slices, theme, money);
  }, [visible, form, theme, money]);
  const link = (id: string): string => linkTo(view, enter(view, model, by, id));
  const amounts = visible.map((item) => item.total);
  const share = (amount: number): string => percent(shareOf(amount, amounts) ?? 0);

  return (
    <>
      <h1>
        {place ?? 'Has gastado'}{place && ':'} {money.short(total)}
      </h1>
      <p className="muted lead-small">Gasto de {rangeText(months)}.</p>
      <Tabs view={view} />
      <div className="section-head">
        <Trail view={view} model={model} />
        <div className="choices">
          <BySelect choices={choices} by={by} />
          <Segmented
            label="Forma"
            options={[{ value: '', text: 'Barras' }, { value: 'donut', text: 'Anillo' }, { value: 'map', text: 'Mosaico' }]}
            value={form}
            onChange={(v) => go({ v, o: 0, off: view.off.filter((id) => id !== OTHER) })}
          />
        </div>
      </div>

      {items.length === 0 ? (
        <p>No hay gastos con estos filtros.</p>
      ) : (
        <div className="split">
          <ChartOrTable
            id="reparto"
            view={view}
            chart={
              visible.length === 0 ? (
                NOTHING_LEFT
              ) : form === '' ? (
                <Bars
                  items={visible.map((item) => ({
                    id: item.id,
                    name: item.name,
                    amount: item.total,
                    color: colorOf(theme, item.color),
                    href: link(item.id),
                    value: (
                      <>
                        {money.short(item.total)} <small>{share(item.total)}</small>
                      </>
                    ),
                  }))}
                />
              ) : (
                <Chart
                  label={form === 'map' ? 'Mosaico con el reparto del gasto' : 'Anillo con el reparto del gasto'}
                  option={option}
                  onClick={({ data }) => {
                    const id = typeof data === 'object' ? data?.id : undefined;
                    if (id) go(enter(view, model, by, id));
                  }}
                />
              )
            }
            head={[BY_NAMES[by], 'Gasto', 'Parte']}
            rows={visible.map((item) => [<a href={link(item.id)}>{item.name}</a>, money.full(item.total), share(item.total)])}
          >
            <p className="muted">
              {form === '' ? (
                'Pulsa un elemento para entrar en él.'
              ) : (
                <>
                  <span className="with-mouse">Pulsa una parte para entrar en ella.</span>
                  <span className="with-touch">Toca para ver el importe. Para entrar, usa la flecha de la lista.</span>
                </>
              )}
            </p>
          </ChartOrTable>
          <div>
            <Legend
              money={money}
              off={view.off}
              items={items.map((item) => ({
                id: item.id,
                name: item.name,
                color: colorOf(theme, item.color),
                amount: item.total,
                href: link(item.id),
                hrefLabel: `Entrar en ${item.name}`,
              }))}
            />
            {empty > 0 && <p className="muted">{plural(empty, 'elemento sin gasto, oculto.', 'elementos sin gasto, ocultos.')}</p>}
            <p>
              <a href={linkTo(view, { ...LOCAL, l: view.l, g: view.g, c: view.c, s: 'movimientos', k: 'out', n: lengthOf(view) })}>
                Ver los movimientos{place ? ` de ${place}` : ''}
              </a>
            </p>
          </div>
        </div>
      )}

      {(inFavor.length > 0 || (place === null && model.settings.aside.length > 0)) && (
        <div className="cards">
          {inFavor.length > 0 && (
            <Card title="Más entradas que gasto" note={`Reembolsos y devoluciones. No salen en el gráfico, pero restan: el gasto queda en ${money.short(total)}.`}>
              <Bars
                items={inFavor.map((item) => ({
                  id: item.id,
                  name: item.name,
                  amount: item.total,
                  color: 'var(--good)',
                  href: link(item.id),
                  value: <span className="good">+{money.short(0 - item.total)}</span>,
                }))}
              />
            </Card>
          )}
          {place === null && <Aside {...props} />}
        </div>
      )}
    </>
  );
}

// Lo que se ha puesto aparte del gasto en los ajustes (AJU-1).
export function Aside({ model, view, money, flows, months }: SectionProps) {
  const rows = asideGroups(model, flows, months);
  if (rows.length === 0) return null;
  return (
    <Card title="Aparte del gasto" note="No cuenta en los totales. El acumulado es desde el principio: en un préstamo, lo que falta por devolver.">
      <Bars
        items={rows.map((row) => ({
          id: row.id,
          name: row.name,
          note: `Acumulado: ${money.short(row.ever)}`,
          amount: row.total,
          color: row.total < 0 ? 'var(--good)' : 'var(--muted)',
          href: linkTo(view, { ...LOCAL, s: 'gastos', tab: view.s === 'flujo' ? 'evo' : '', z: view.z, ...groupPath(row.id) }),
          value: money.short(row.total),
        }))}
      />
      <p>
        <a href={linkTo(view, { ...LOCAL, s: 'ajustes' })}>Cambiar qué va aparte</a>
      </p>
    </Card>
  );
}

// ---------- Evolución ----------

function Evolution(props: SectionProps) {
  const { model, view, money, flows, months } = props;
  const zoom = monthZoom(props, months);
  const theme = useTheme();
  const { choices, by, path, place } = useLevel(props);
  const lines = view.v === 'lines';
  const share = view.pct === 1;

  const { series, empty } = useMemo(() => breakdown(model, flows, path, by, months, view.o), [model, flows, path, by, months, view.o]);
  const visible = useMemo(() => series.filter((item) => !view.off.includes(item.id)), [series, view.off]);
  const option = useMemo(() => spendingOption(months, visible, { lines, share }, theme, money), [months, visible, lines, share, theme, money]);
  const inPath = useMemo(() => sumByMonth(spendingIn(flows, path), months), [flows, path, months]);

  // El mes en curso no ha terminado: no entra en la media.
  const complete = inPath.filter((_, index) => months[index] !== model.current);

  const into = (id: string): Partial<View> => enter(view, model, by, id);
  const movementsOf = (id: string, month: string): Partial<View> => ({
    ...into(id),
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
      <Tabs view={view} />
      <div className="section-head">
        <Trail view={view} model={model} />
        <div className="choices">
          <BySelect choices={choices} by={by} />
          <Segmented label="Forma" options={[{ value: '', text: 'Barras' }, { value: 'lines', text: 'Líneas' }]} value={lines ? 'lines' : ''} onChange={(v) => go({ v })} />
          <Segmented
            label="Medida"
            options={[{ value: 0, text: 'Importe' }, { value: 1, text: '%', label: 'Porcentaje de cada mes' }]}
            value={view.pct}
            onChange={(pct) => go({ pct })}
          />
        </div>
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
                NOTHING_LEFT
              ) : (
                <Chart
                  label={`${lines ? 'Líneas' : 'Barras apiladas'} con el gasto de cada mes`}
                  option={option}
                  zoom={zoom}
                  onClick={({ dataIndex, seriesId }) =>
                    go(by === 'payee' && seriesId !== OTHER && dataIndex !== undefined ? movementsOf(seriesId, months[dataIndex]!) : into(seriesId))
                  }
                />
              )
            }
            head={['Mes', ...visible.map((item) => item.name), 'Total']}
            rows={months
              .map((month, index) => {
                const amounts = visible.map((item) => item.values[index]!);
                const text = (amount: number): string => (share ? percent(shareOf(amount, amounts) ?? 0) : money.full(amount));
                return [
                  shortMonth(month),
                  ...visible.map((item, position) =>
                    item.id === OTHER || amounts[position] === 0 ? (
                      text(amounts[position]!)
                    ) : (
                      <a href={linkTo(view, movementsOf(item.id, month))}>{text(amounts[position]!)}</a>
                    ),
                  ),
                  money.full(sum(amounts)),
                ];
              })
              .reverse()}
          >
            <p className="muted">
              <span className="with-mouse">Pulsa un dato para entrar. Rueda para acercar o alejar; arrastra para moverte.</span>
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
                href: linkTo(view, into(item.id)),
                hrefLabel: by === 'payee' && item.id !== OTHER ? `Ver los movimientos de ${item.name}` : `Entrar en ${item.name}`,
              }))}
            />
            {empty > 0 && <p className="muted">{plural(empty, 'elemento sin gasto, oculto.', 'elementos sin gasto, ocultos.')}</p>}
            <p>
              <a href={linkTo(view, { ...LOCAL, l: view.l, g: view.g, c: view.c, z: view.z, s: 'movimientos', k: 'out', n: lengthOf(view) })}>
                Ver los movimientos{place ? ` de ${place}` : ''}
              </a>
            </p>
          </div>
        </div>
      )}
    </>
  );
}

// ---------- Comparar ----------

function Comparison(props: SectionProps) {
  const { model, view, money, flows, month } = props;
  const { choices, by, path, place } = useLevel(props);
  const other = monthBefore(month, view.cmp === 'year' ? 12 : 1);
  const rows = useMemo(() => compareMonths(model, flows, path, by, month, other), [model, flows, path, by, month, other]);
  const now = sum((rows ?? []).map((row) => row.now));
  const before = sum((rows ?? []).map((row) => row.before));
  const day = lastComparableDay(model, month);
  const verb = month === model.current ? 'Llevas gastado' : 'Gastaste';
  const link = (id: string): string => linkTo(view, { ...enter(view, model, by, id), ...(by === 'payee' && { m: view.m, n: 1 }) });

  return (
    <>
      <h1>
        {place && `${place}: `}
        {rows === null
          ? place ? 'sin comparación' : 'Sin comparación'
          : now === before
            ? `${place ? verb.toLowerCase() : verb} lo mismo que en ${longMonth(other)}`
            : `${place ? '' : `${verb} `}${money.short(Math.abs(now - before))} ${now > before ? 'más' : 'menos'} que en ${longMonth(other)}`}
      </h1>
      <p className="muted lead-small">
        {rows === null
          ? `No hay datos de ${longMonth(other)}.`
          : `${money.short(now)} en ${longMonth(month)} frente a ${money.short(before)}. ${
              day < 31 ? `Se comparan los días 1 a ${day} de los dos meses, porque ${monthName(month)} no ha terminado.` : 'Son meses completos.'
            }`}
      </p>
      <Tabs view={view} />
      <div className="section-head">
        <Trail view={view} model={model} />
        <div className="choices">
          <BySelect choices={choices} by={by} />
          <Segmented
            label="Comparar con"
            options={[{ value: '', text: 'Mes anterior' }, { value: 'year', text: 'Año pasado' }]}
            value={view.cmp}
            onChange={(cmp) => go({ cmp })}
          />
        </div>
      </div>
      {rows !== null && rows.length === 0 && <p>No hay gastos con estos filtros en ninguno de los dos meses.</p>}
      {rows !== null && rows.length > 0 && (
        <ChartOrTable
          id="comparar"
          view={view}
          chart={
            <Bars
              diverging
              items={rows.map((row) => ({
                id: row.id,
                name: row.name,
                note: `${money.short(row.before)} → ${money.short(row.now)}`,
                amount: row.change,
                color: row.change > 0 ? 'var(--bad)' : 'var(--good)',
                href: link(row.id),
                value: <Change amount={row.change} money={money} good={row.change <= 0} />,
              }))}
            />
          }
          head={[BY_NAMES[by], longMonth(other), longMonth(month), 'Diferencia']}
          rows={rows.map((row) => [<a href={link(row.id)}>{row.name}</a>, money.full(row.before), money.full(row.now), money.full(row.change)])}
        >
          <p className="muted">Arriba, lo que más sube; abajo, lo que más baja.</p>
        </ChartOrTable>
      )}
    </>
  );
}

// ---------- Calendario ----------

const WEEK = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const WEEK_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

function Calendar(props: SectionProps) {
  const { model, view, money, flows, month } = props;
  const { path, place } = useLevel(props);
  const days = useMemo(() => dailySpending(flows, path, month), [flows, path, month]);
  const largest = Math.max(1, ...days);
  const [year, number] = month.split('-').map(Number) as [number, number];
  // Lunes es 0.
  const start = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
  const until = lastComparableDay(model, month);
  const passed = Math.min(until, days.length);
  const withSpending = days.filter((amount) => amount > 0).length;
  const chosen = view.d > 0 && view.d <= passed ? view.d : 0;
  const list: Flow[] = chosen ? spendingIn(flows, path).filter((flow) => flow.month === month && flow.day === chosen) : [];

  return (
    <>
      <h1>{place ? `${place} en ` : 'Gastos de '}{longMonth(month)}, día a día</h1>
      <p className="muted lead-small">
        {money.short(sum(days))} en total. {plural(withSpending, 'día con gasto', 'días con gasto')} y {passed - withSpending} sin gasto.
      </p>
      <Tabs view={view} />
      <div className="section-head">
        <Trail view={view} model={model} />
      </div>
      <div className="split">
        <ChartOrTable
          id="calendario"
          view={view}
          chart={
            <div className="calendar">
              {WEEK_LETTERS.map((letter, index) => (
                <span key={letter} className="weekday" aria-label={WEEK[index]}>
                  {letter}
                </span>
              ))}
              {days.map((amount, index) => {
                const day = index + 1;
                const level = amount > 0 ? 12 + Math.round(Math.sqrt(amount / largest) * 50) : 0;
                return (
                  <button
                    key={day}
                    type="button"
                    style={{
                      gridColumnStart: index === 0 ? start + 1 : undefined,
                      background: `color-mix(in srgb, var(--data) ${level}%, var(--soft))`,
                    }}
                    disabled={day > passed}
                    aria-pressed={chosen === day}
                    aria-label={`${WEEK[(start + index) % 7]} ${day}: ${money.full(amount)}`}
                    onClick={() => go({ d: chosen === day ? 0 : day })}
                  >
                    <span>{day}</span>
                    <small>{amount !== 0 && money.short(amount)}</small>
                  </button>
                );
              })}
            </div>
          }
          head={['Día', 'Gasto']}
          rows={days.slice(0, passed).map((amount, index) => [String(index + 1), money.full(amount)])}
        >
          <p className="muted">Cuanto más intenso, más gasto. Pulsa un día para ver sus movimientos.</p>
        </ChartOrTable>
        <div role="status">
          {chosen === 0 ? (
            <p className="muted">No has elegido ningún día.</p>
          ) : (
            <>
              <h2>
                {chosen} de {monthName(month)}: {money.full(days[chosen - 1]!)}
              </h2>
              {list.length === 0 ? <p>Sin gastos ese día.</p> : <MovementTable list={list} money={money} compact />}
            </>
          )}
        </div>
      </div>
    </>
  );
}

// ---------- Plan ----------

function Plan(props: SectionProps) {
  const { model, view, money, month } = props;
  const inside = (row: PlanRow): boolean =>
    (view.g === '' || row.groupId === view.g) && (view.c === '' || row.categoryId === view.c) &&
    (view.l === '' || model.groups.find((group) => group.id === row.groupId)?.classId === view.l);
  const { over, within } = planOf(model, month, view.xc);
  const [exceeded, rest] = [over.filter(inside), within.filter(inside)];
  const all = [...exceeded, ...rest];
  const missing = 0 - sum(exceeded.map((row) => row.available));

  return (
    <>
      <h1>
        {all.length === 0
          ? 'Sin datos del plan'
          : exceeded.length === 0
            ? 'Ninguna categoría excedida'
            : plural(exceeded.length, 'categoría excedida', 'categorías excedidas')}
      </h1>
      <p className="muted lead-small">
        {all.length === 0
          ? `YNAB no tiene nada asignado en ${longMonth(month)}.`
          : `En ${longMonth(month)}: ${money.short(sum(all.map((row) => row.assigned)))} asignados y ${money.short(sum(all.map((row) => row.spent)))} gastados.${
              missing > 0 ? ` Faltan ${money.short(missing)} para cubrir las excedidas.` : ''
            }`}
        {view.xa.length > 0 && ' El filtro de cuentas no afecta al plan.'}
      </p>
      <Tabs view={view} />
      <div className="section-head">
        <Trail view={view} model={model} />
      </div>
      {all.length > 0 && (
        <ChartOrTable
          id="plan"
          view={view}
          chart={
            <div className="cards">
              {exceeded.length > 0 && (
                <Card title="Excedidas" note="Su disponible está en negativo.">
                  <PlanBars rows={exceeded} view={view} money={money} />
                </Card>
              )}
              {rest.length > 0 && (
                <Card title="Con saldo" note="Primero, las que están más cerca de agotarse.">
                  <PlanBars rows={rest} view={view} money={money} />
                </Card>
              )}
            </div>
          }
          head={['Categoría', 'Asignado', 'Gastado', 'Disponible']}
          rows={all.map((row) => [row.categoryName, money.full(row.assigned), money.full(row.spent), money.full(row.available)])}
        >
          <p className="muted">El disponible incluye lo que quedó de meses anteriores, como en YNAB.</p>
        </ChartOrTable>
      )}
    </>
  );
}

const PlanBars = ({ rows, view, money }: { rows: PlanRow[]; view: View; money: Money }) => (
  <Bars
    items={rows.map((row) => ({
      id: row.categoryId,
      name: row.categoryName,
      note: `${money.short(row.spent)} de ${money.short(row.assigned)} asignados`,
      amount: row.available < 0 ? 1 : usedShare(row),
      color: row.available < 0 ? 'var(--bad)' : 'var(--data)',
      href: linkTo(view, { ...LOCAL, s: 'gastos', n: 1, g: row.groupId, c: row.categoryId }),
      value: row.available < 0 ? <b className="bad">Excedida {money.short(0 - row.available)}</b> : <>Quedan {money.short(row.available)}</>,
    }))}
  />
);
