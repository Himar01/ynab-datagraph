import { useMemo } from 'react';

import {
  OTHER, asideGroups, breakdown, classesOf, comparePeriods, dailySpending, lastComparableDay, nameOf, planOf, shareOf, spendingIn, sum, sumBySlot,
  usedShare,
} from '../calc.ts';
import type { By, Flow, PlanRow } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { inPeriodText, longMonth, monthName, ofPeriod, percent, periodText, plural, shortDate, slotShort } from '../format.ts';
import type { Money } from '../format.ts';
import { donutOption, mosaicOption, spendingOption } from '../options.ts';
import type { Slice } from '../options.ts';
import { BY_NAMES, Bars, Card, Change, ChartOrTable, CutNote, Legend, Trail, enter, groupPath, pathOf } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { comparison, monthsIn } from '../period.ts';
import type { Slot } from '../period.ts';
import { Segmented, Select } from '../pieces.tsx';
import { LOCAL, SPENDING_TABS, samePeriodAs, withPeriod } from '../state.ts';
import type { View } from '../state.ts';
import { colorOf, useTheme } from '../theme.ts';
import { go, linkTo } from '../useView.ts';
import { MovementTable } from './Movimientos.tsx';

const TAB_NAMES: Record<(typeof SPENDING_TABS)[number], string> = { '': 'Distribución', evo: 'Evolución', comp: 'Comparar', cal: 'Calendario', plan: 'Plan' };

// El nivel y el desglose se conservan al cambiar de pestaña; lo quitado con la leyenda, no.
export const spendingTabs = (view: View) =>
  SPENDING_TABS.map((tab) => ({ name: TAB_NAMES[tab], href: linkTo(view, { v: '', d: 0, o: 0, off: [], tab }), current: view.tab === tab }));

const PANELS = { '': Distribution, evo: Evolution, comp: Comparison, cal: Calendar, plan: Plan };

export function Gastos(props: SectionProps) {
  const Panel = PANELS[props.view.tab as keyof typeof PANELS];
  return <Panel {...props} />;
}

// El calendario y el plan son de un solo mes: con más fechas elegidas, enseñan el último.
const OneMonth = ({ period }: SectionProps) => (monthsIn(period).length > 1 ? <> Es el último mes de las fechas elegidas.</> : null);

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
  const { model, view, money, inside, period } = props;
  const theme = useTheme();
  const { choices, by, path, place } = useLevel(props);
  const months = useMemo(() => monthsIn(period), [period]);
  const form = view.v === 'donut' || view.v === 'map' ? view.v : '';
  const { series, empty } = useMemo(
    () => breakdown(model, inside, path, by, months, view.o, form === 'donut' ? undefined : NAMED_ITEMS),
    [model, inside, path, by, months, view.o, form],
  );
  const total = useMemo(() => sum(spendingIn(inside, path).map((flow) => flow.amount)), [inside, path]);
  const items = series.filter((item) => item.total > 0);
  const inFavor = series.filter((item) => item.total < 0);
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
      <p className="muted lead-small">Gasto {ofPeriod(period)}.</p>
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
              <a href={linkTo(view, { ...LOCAL, ...samePeriodAs(view), l: view.l, g: view.g, c: view.c, s: 'movimientos', k: 'out' })}>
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
export function Aside({ model, view, money, flows, period }: SectionProps) {
  const rows = asideGroups(model, flows, period);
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
          href: linkTo(view, { ...LOCAL, ...samePeriodAs(view), s: 'gastos', ...groupPath(row.id) }),
          value: money.short(row.total),
        }))}
      />
      <p>
        <a href={linkTo(view, { ...LOCAL, s: 'ajustes', tab: 'own' })}>Cambiar qué va aparte</a>
      </p>
    </Card>
  );
}

// ---------- Evolución ----------

function Evolution(props: SectionProps) {
  const { model, view, money, inside, slots, period } = props;
  const theme = useTheme();
  const { choices, by, path, place } = useLevel(props);
  const lines = view.v === 'lines';
  const share = view.pct === 1;

  const byDay = slots[0]!.id.length === 10;
  const ids = useMemo(() => slots.map((slot) => slot.id), [slots]);
  const { series, empty } = useMemo(() => breakdown(model, inside, path, by, ids, view.o), [model, inside, path, by, ids, view.o]);
  const visible = useMemo(() => series.filter((item) => !view.off.includes(item.id)), [series, view.off]);
  const option = useMemo(() => spendingOption(slots, visible, { lines, share }, theme, money), [slots, visible, lines, share, theme, money]);
  const inPath = useMemo(() => sumBySlot(spendingIn(inside, path), ids), [inside, path, ids]);

  // Lo que no ha terminado, o está cortado por las fechas elegidas, no entra en la media.
  const complete = inPath.filter((_, index) => !slots[index]!.cut && (byDay ? slots[index]!.to <= model.today : slots[index]!.to < model.today));

  const into = (id: string): Partial<View> => enter(view, model, by, id);
  const movementsOf = (id: string, slot: Slot): Partial<View> => ({ ...into(id), s: 'movimientos', ...withPeriod(slot, model.span) });

  return (
    <>
      <h1>
        {place ? `${place}: ` : 'Gastas '}
        {complete.length > 0 ? `${money.short(Math.round(sum(complete) / complete.length))} al ${byDay ? 'día' : 'mes'}` : money.short(sum(inPath))}
      </h1>
      <p className="muted lead-small">
        {complete.length > 0 &&
          `${byDay ? `Media de ${plural(complete.length, 'día', 'días')}` : complete.length === 1 ? 'En el único mes completo' : `Media de los ${complete.length} meses completos`}. `}
        En total, {money.short(sum(inPath))} {ofPeriod(period)}.<CutNote slots={slots} />
      </p>
      <div className="section-head">
        <Trail view={view} model={model} />
        <div className="choices">
          <BySelect choices={choices} by={by} />
          <Segmented label="Forma" options={[{ value: '', text: 'Barras' }, { value: 'lines', text: 'Líneas' }]} value={lines ? 'lines' : ''} onChange={(v) => go({ v })} />
          <Segmented
            label="Medida"
            options={[{ value: 0, text: 'Importe' }, { value: 1, text: '%', label: 'Porcentaje de cada barra' }]}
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
            chart={
              visible.length === 0 ? (
                NOTHING_LEFT
              ) : (
                <Chart
                  label={`${lines ? 'Líneas' : 'Barras apiladas'} con el gasto de cada ${byDay ? 'día' : 'mes'}`}
                  option={option}
                  onClick={({ dataIndex, seriesId }) =>
                    go(by === 'payee' && seriesId !== OTHER && dataIndex !== undefined ? movementsOf(seriesId, slots[dataIndex]!) : into(seriesId))
                  }
                />
              )
            }
            head={[byDay ? 'Día' : 'Mes', ...visible.map((item) => item.name), 'Total']}
            rows={slots
              .map((slot, index) => {
                const amounts = visible.map((item) => item.values[index]!);
                const text = (amount: number): string => (share ? percent(shareOf(amount, amounts) ?? 0) : money.full(amount));
                return [
                  slotShort(slot),
                  ...visible.map((item, position) =>
                    item.id === OTHER || amounts[position] === 0 ? (
                      text(amounts[position]!)
                    ) : (
                      <a href={linkTo(view, movementsOf(item.id, slot))}>{text(amounts[position]!)}</a>
                    ),
                  ),
                  money.full(sum(amounts)),
                ];
              })
              .reverse()}
          >
            <p className="muted">
              <span className="with-mouse">Pulsa un dato para entrar.</span>
              <span className="with-touch">Toca para ver el importe. Para entrar, usa la flecha de la lista.</span>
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
              <a href={linkTo(view, { ...LOCAL, ...samePeriodAs(view), l: view.l, g: view.g, c: view.c, s: 'movimientos', k: 'out' })}>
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
  const { model, view, money, flows, period } = props;
  const { choices, by, path, place } = useLevel(props);
  const compared = useMemo(() => comparison(period, view.cmp, model.span, model.today), [period, view.cmp, model]);
  const rows = useMemo(() => (compared ? comparePeriods(model, flows, path, by, compared.now, compared.before) : []), [model, flows, path, by, compared]);
  const now = sum(rows.map((row) => row.now));
  const before = sum(rows.map((row) => row.before));
  const verb = compared?.ongoing ? 'Llevas gastado' : 'Gastaste';
  const link = (id: string): string => linkTo(view, enter(view, model, by, id));

  return (
    <>
      <h1>
        {place && `${place}: `}
        {compared === null
          ? place ? 'sin comparación' : 'Sin comparación'
          : now === before
            ? `${place ? verb.toLowerCase() : verb} lo mismo que ${inPeriodText(compared.other)}`
            : `${place ? '' : `${verb} `}${money.short(Math.abs(now - before))} ${now > before ? 'más' : 'menos'} que ${inPeriodText(compared.other)}`}
      </h1>
      <p className="muted lead-small">
        {compared === null
          ? `No hay datos de ${view.cmp === 'year' ? 'las mismas fechas del año pasado' : 'un periodo anterior igual de largo'}. Elige unas fechas más recientes o más cortas.`
          : `${money.short(now)} ${inPeriodText(period)}, frente a ${money.short(before)}. ${
              compared.ongoing ? `Como no ha terminado, del otro periodo se cuenta hasta el ${shortDate(compared.before.to)}.` : ''
            }`}
      </p>
      <div className="section-head">
        <Trail view={view} model={model} />
        <div className="choices">
          <BySelect choices={choices} by={by} />
          <Segmented
            label="Comparar con"
            options={[{ value: '', text: 'Periodo anterior' }, { value: 'year', text: 'Año pasado' }]}
            value={view.cmp}
            onChange={(cmp) => go({ cmp })}
          />
        </div>
      </div>
      {compared && rows.length === 0 && <p>No hay gastos con estos filtros en ninguno de los dos periodos.</p>}
      {compared && rows.length > 0 && (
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
          head={[BY_NAMES[by], periodText(compared.other), periodText(period), 'Diferencia']}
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
  const list: Flow[] = chosen
    ? spendingIn(flows, path).filter((flow) => flow.month === month && flow.day === chosen).sort((a, b) => b.amount - a.amount)
    : [];

  return (
    <>
      <h1>{place ? `${place} en ` : 'Gastos de '}{longMonth(month)}, día a día</h1>
      <p className="muted lead-small">
        {money.short(sum(days))} en total. {plural(withSpending, 'día con gasto', 'días con gasto')} y {passed - withSpending} sin gasto.<OneMonth {...props} />
      </p>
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
              {list.length === 0 ? <p>Sin gastos ese día.</p> : <MovementTable list={list} money={money} without={['date', 'account']} />}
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
        <OneMonth {...props} />
      </p>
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
                <Card title="Con saldo" note="De mayor a menor gasto.">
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
      href: linkTo(view, { ...LOCAL, s: 'gastos', g: row.groupId, c: row.categoryId }),
      value: row.available < 0 ? <b className="bad">Excedida {money.short(0 - row.available)}</b> : <>Quedan {money.short(row.available)}</>,
    }))}
  />
);
