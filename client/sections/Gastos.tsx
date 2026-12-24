import { useMemo } from 'react';

import { tr } from '../../server/language.ts';

import {
  NONE, OTHER, PALETTE_SIZE, asideGroups, breakdown, classIdOf, classNameOf, classesOf, comparePeriods, dailySpending, groupColors, idOf, lastComparableDay, nameOf,
  orderOf, planOf, rangeOf, shareOf, spendingIn, sum, sumBySlot, totals, usedShare, withClass,
} from '../calc.ts';
import type { Breakdown, By, Difference, Flow, Fold, Model, Path, PlanRow, Series } from '../calc.ts';
import { Chart } from '../Chart.tsx';
import { compareSlots, inMoney } from '../compare.ts';
import { CompareHint } from '../CompareLayer.tsx';
import { groupOf, othersId } from '../detail.ts';
import type { Level } from '../detail.ts';
import { inPeriodText, longDate, longMonth, ofPeriod, percent, periodText, plural, shortDate, slotShort } from '../format.ts';
import type { Money } from '../format.ts';
import { enter, leave } from '../levels.ts';
import { Mosaic } from '../Mosaic.tsx';
import type { TileSet } from '../Mosaic.tsx';
import { spendingOption } from '../options.ts';
import { BY_NAMES, Card, Change, ChartOrTable, CutNote, HiddenNote, Lines, Rows, SetHeading, Title, Trail, WithShare, classRows, markOf, pathOf } from '../parts.tsx';
import type { RowItem, SectionProps } from '../parts.tsx';
import { comparison, monthsIn, wholeMonths } from '../period.ts';
import type { Period } from '../period.ts';
import { Segmented } from '../pieces.tsx';
import { Ring } from '../Ring.tsx';
import { inGroups, isOthers, itemIdOf, listed, plainItem, setsOf } from '../sets.ts';
import type { Item } from '../sets.ts';
import type { Part } from '../shares.tsx';
import { LOCAL, SPENDING_TABS, samePeriodAs } from '../state.ts';
import type { View } from '../state.ts';
import { colorOf, tileColor, useTheme } from '../theme.ts';
import type { Theme } from '../theme.ts';
import { go, isOpen, linkTo, openDetail } from '../useView.ts';

const TAB_NAMES: Record<(typeof SPENDING_TABS)[number], string> = { '': tr('Distribución', 'Breakdown'), evo: tr('Evolución', 'Trend'), comp: tr('Comparar', 'Compare'), cal: tr('Calendario', 'Calendar'), plan: 'Plan' };

// El nivel y el desglose se conservan al cambiar de pestaña; lo quitado de la lista, no.
export const spendingTabs = (view: View) =>
  SPENDING_TABS.map((tab) => ({ name: TAB_NAMES[tab], href: linkTo(view, { v: '', o: 0, off: [], tab }), current: view.tab === tab }));

const PANELS = { '': Distribution, evo: Evolution, comp: Comparison, cal: Calendar, plan: Plan };

export function Gastos(props: SectionProps) {
  const Panel = PANELS[props.view.tab as keyof typeof PANELS];
  return <Panel {...props} />;
}

// ---------- Nivel y desglose ----------

interface Place {
  choices: By[];
  by: By;
  path: Path;
  // Nombre de lo que está en grande. `null` si es todo el gasto.
  place: string | null;
}

export function levelIn({ model, view }: Pick<SectionProps, 'model' | 'view'>): Place {
  // La primera opción es la de partida.
  const choices: By[] =
    view.c !== ''
      ? ['payee']
      : view.g !== ''
        ? ['category', 'payee']
        : view.l === '' && classesOf(model).length > 0
          ? ['group', 'category', 'payee', 'class']
          : ['group', 'category', 'payee'];
  return {
    choices,
    by: choices.find((choice) => choice === view.by) ?? choices[0]!,
    path: { ...pathOf(view), payee: '' },
    place: view.c !== '' ? nameOf(model, 'category', view.c) : view.g !== '' ? nameOf(model, 'group', view.g) : view.l !== '' ? nameOf(model, 'class', view.l) : null,
  };
}

const useLevel = ({ model, view }: SectionProps): Place => useMemo(() => levelIn({ model, view }), [model, view.l, view.g, view.c, view.by]);

// En las barras y en el mosaico cada elemento lleva su nombre: caben más que colores hay en la paleta.
const NAMED_ITEMS = 20;
// Lo que no llega a esta parte sería un cuadro sin sitio para nada (GAS-8).
const LEAST_TILE = 0.01;
const MOST_TILES = 30;
const isMosaic = (view: View): boolean => view.s === 'gastos' && view.tab === '' && view.v === 'map';
const foldOf = (view: View, by: By): Fold =>
  isMosaic(view) && (by === 'category' || by === 'payee')
    ? { size: MOST_TILES, least: LEAST_TILE }
    : { size: view.tab === 'evo' || view.v === 'donut' ? PALETTE_SIZE : NAMED_ITEMS, least: 0 };

// En qué conjuntos va el mosaico: las categorías por grupo y los grupos por clase. `null` si no hay nada que agrupar (GAS-10).
function setsBy(model: Model, view: View, by: By): 'group' | 'class' | null {
  if (!isMosaic(view) || view.o > 0) return null;
  if (by === 'category' && view.g === '') return 'group';
  return by === 'group' && view.l === '' && classesOf(model).length > 0 ? 'class' : null;
}

// Qué tramo de un nivel se está dibujando. Lo que sigue está en «Otros». Con uno en cada grupo, el nivel se dibuja entero.
export function drawnRange(model: Model, view: View, seen: Flow[], path: Path, by: By): { ids: string[]; from: number; until: number } {
  const { ids, amounts } = orderOf(model, seen, path, by);
  if (setsBy(model, view, by) === 'group') return { ids, from: 0, until: ids.length };
  const [from, until] = rangeOf(ids.map((id) => amounts.get(id)!), view.o, foldOf(view, by));
  return { ids, from, until };
}

// En el mosaico, una categoría lleva el color de su grupo: su nombre ya está escrito dentro.
export function tileSlot(model: Model, view: View, seen: Flow[], path: Path, by: By): ((id: string) => number | null) | null {
  if (!isMosaic(view) || by !== 'category') return null;
  const colors = groupColors(model, seen, path);
  return (id) => colors.get(id === NONE ? NONE : groupOf(model, id)) ?? null;
}

// El color con el que se dibuja en esta vista.
export const paintOf = (theme: Theme, view: View) => (slot: number | null): string => (isMosaic(view) ? tileColor(slot) : colorOf(theme, slot));

// Lo que se dibuja en Distribución y en Evolución.
export function chartSeries({ model, view, inside, period, slots }: SectionProps): Breakdown & { series: Item[] } {
  const { path, by } = levelIn({ model, view });
  const ids = view.tab === 'evo' ? slots.map((slot) => slot.id) : monthsIn(period);
  const sets = setsBy(model, view, by);
  if (sets === 'group') {
    const found = breakdown(model, inside, path, by, ids, 0, Infinity);
    const colors = groupColors(model, inside, path);
    return { ...found, series: inGroups(model, found.series, LEAST_TILE).map((item) => ({ ...item, color: colors.get(item.set || item.id) ?? null })) };
  }
  const { size, least } = foldOf(view, by);
  const found = breakdown(model, inside, path, by, ids, view.o, size, least);
  const slotOf = tileSlot(model, view, inside, path, by);
  const series = found.series.map((series): Item => {
    const item = plainItem(series, by, found.until);
    if (slotOf) return { ...item, color: item.id === OTHER ? null : slotOf(item.id) };
    const klass = classIdOf(model, item.id);
    return sets === null || klass === NONE || klass === OTHER ? item : { ...item, set: klass, setName: classNameOf(model, item.id) };
  });
  return { ...found, series };
}

function useSeries(props: SectionProps) {
  const { model, view, inside, period, slots } = props;
  return useMemo(() => chartSeries(props), [model, inside, period, slots, view.l, view.g, view.c, view.by, view.o, view.tab, view.v]);
}

// Los grupos van por clases. Dentro de una sola no hace falta: su nombre ya está en el título.
const inClasses = (view: View, by: By): boolean => by === 'group' && view.l === '';

const arranged = <T extends Series>(model: Model, view: View, by: By, series: T[]): (T & { klass?: string })[] =>
  inClasses(view, by) ? withClass(model, series, (item) => item.total) : series;

// Con «Otros», parte de los grupos de una clase está ahí dentro: su total quedaría incompleto y no se enseña.
const isWholeList = (view: View, items: { id: string }[]): boolean => view.o === 0 && !items.some((item) => item.id === OTHER);

const listInClasses = (model: Model, view: View, rows: RowItem[], money: Money): RowItem[] =>
  classRows(model, rows, isWholeList(view, rows) ? money.short : null, {
    off: view.off,
    into: (id) => (setsBy(model, view, 'group') && id !== NONE && id !== OTHER ? enter(view, 'class', id) : null),
  });

// Las mismas filas que `items`, con el nombre de cada grupo encima de lo suyo.
const listInGroups = (view: View, items: Item[], rows: RowItem[], money: Money): RowItem[] =>
  rows.map((row, index) => {
    const { set, setName } = items[index]!;
    if (index === 0 ? set === '' : items[index - 1]!.set === set) return row;
    const total = sum(items.filter((item) => item.set === set && !view.off.includes(item.id)).map((item) => item.total));
    return { ...row, heading: <SetHeading name={setName || tr('El resto', 'The rest')} total={money.short(total)} into={set === '' ? null : enter(view, 'group', set)} /> };
  });

// Una columna más en las tablas de grupos.
const classColumn = (klass: string | undefined): string[] => (klass ? [klass] : []);

// Lo que se abre al pulsar un elemento del gráfico. «Otros» empieza en `until`.
const levelOf = (by: By, until: number, id: string): Level => (id === OTHER ? { kind: 'other', id: othersId(by, until) } : { kind: by, id });

const useMark = ({ model, view, slots }: SectionProps, by: By) =>
  useMemo(
    // En el mosaico por categorías, un grupo pequeño es un solo cuadro.
    () => markOf(view, slots, (level) => (level.kind === 'other' || level.kind === by || (level.kind === 'group' && setsBy(model, view, by) === 'group') ? itemIdOf(level) : level.kind === 'out' ? '' : null)),
    [model, view.det, view.dr, view.v, slots, by],
  );

// Todas las formas de repartir el gasto, a la vista (GAS-7).
const ByChoice = ({ choices, by }: Place) =>
  choices.length > 1 && (
    <Segmented
      className="by"
      label={tr('Ver por', 'View by')}
      value={by}
      options={choices.map((value) => ({ value, text: BY_NAMES[value] }))}
      onChange={(value) => go({ by: value === choices[0] ? '' : value, o: 0, off: [], det: '', dr: '' })}
    />
  );

const NOTHING_LEFT = <p className="empty">{tr('Has quitado todos los elementos. Devuelve alguno desde la lista.', 'You have removed every item. Bring one back from the list.')}</p>;

// El calendario y el plan son de un solo mes: con más fechas elegidas, enseñan el último.
const OneMonth = ({ period }: SectionProps) => (monthsIn(period).length > 1 ? <> {tr('Es el último mes de las fechas elegidas.', 'It is the last month of the chosen dates.')}</> : null);

const EmptyNote = ({ empty }: { empty: number }) =>
  empty > 0 && <p className="muted">{plural(empty, tr('elemento sin gasto, oculto.', 'item without spending, hidden.'), tr('elementos sin gasto, ocultos.', 'items without spending, hidden.'))}</p>;

const AllMovements = ({ view, place }: { view: View; place: string | null }) => (
  <p>
    <a href={linkTo(view, { ...LOCAL, ...samePeriodAs(view), l: view.l, g: view.g, c: view.c, s: 'movimientos', k: 'out' })}>
      {tr('Buscar en los movimientos', 'Search the transactions')}{place ? tr(` de ${place}`, ` in ${place}`) : ''}
    </a>
  </p>
);

// ---------- Distribución ----------

const BIGGEST = 9;

function Distribution(props: SectionProps) {
  const { model, view, money, inside, period } = props;
  const theme = useTheme();
  const level = useLevel(props);
  const { by, path, place } = level;
  const { series, empty, rest } = useSeries(props);
  const sets = setsBy(model, view, by);
  const spending = useMemo(() => spendingIn(inside, path), [inside, path]);
  const total = sum(spending.map((flow) => flow.amount));
  const biggest = useMemo(() => [...spending].sort((a, b) => b.amount - a.amount).filter((flow) => flow.amount > 0), [spending]);
  const items = useMemo((): (Item & { klass?: string })[] => {
    const spent = series.filter((item) => item.total > 0);
    return sets === 'group' ? listed(spent) : arranged(model, view, by, spent);
  }, [model, series, view.l, by, sets]);
  const inFavor = series.filter((item) => item.total < 0);
  const visible = useMemo(() => items.filter((item) => !view.off.includes(item.id)), [items, view.off]);
  const favor = inFavor.map((item): RowItem => ({
    id: item.id,
    name: item.name,
    amount: item.total,
    color: 'var(--good)',
    level: item.level,
    value: <span className="good">+{money.short(0 - item.total)}</span>,
  }));
  const form = view.v === 'donut' || view.v === 'map' ? view.v : '';
  const mark = useMark(props, by);
  const paint = paintOf(theme, view);
  const counts = useMemo(() => countInside(spending, by, rest), [spending, by, rest]);
  // Un grupo pequeño entre las categorías se entra como un grupo.
  const intoOf = (item: Item) => enter(view, item.level.kind === 'group' ? 'group' : by, item.id);
  const withinOf = (item: Item & { klass?: string }): string | undefined => (sets === 'group' ? item.setName : item.klass);
  const around = sets === 'group' ? tr('Grupo', 'Group') : tr('Clase', 'Class');
  const parts = useMemo(() => {
    const partOf = (item: Item & { klass?: string }): Part => {
      const within = withinOf(item);
      return {
        id: item.id, name: item.name, within: within ? [around, within] : null, color: paint(item.color), amount: item.total,
        level: item.level, count: item.inside > 0 ? plural(item.inside, tr('categoría', 'category'), tr('categorías', 'categories')) : (counts.get(item.id) ?? ''), into: intoOf(item),
      };
    };
    return new Map(visible.map((item) => [item.id, partOf(item)]));
  }, [visible, form, theme, by, counts, view.l, view.g, view.c, view.by, view.o]);
  const tileSets = useMemo(
    () =>
      setsOf(visible, (item) => item.total).map(({ id, name, items: own }): TileSet => {
        const list = own.map((item) => parts.get(item.id)!).sort((a, b) => b.amount - a.amount);
        return {
          id, name, parts: list,
          tint: id !== '' && sets === 'group' ? list[0]!.color : null,
          into: id === '' || sets === null ? null : enter(view, sets, id),
          whole: isWholeList(view, items),
          shaded: by === 'category' && (view.g !== '' || id !== ''),
        };
      }),
    [parts, visible, items, sets],
  );
  const isAround = visible.some(withinOf);
  const amounts = visible.map((item) => item.total);
  const list = items.map((item): RowItem => ({
    ...seriesRow(item, amounts, paint, money, item.level, view.off),
    note: item.inside > 0 && plural(item.inside, tr('categoría', 'category'), tr('categorías', 'categories')),
    into: form === '' ? null : intoOf(item),
  }));
  const up = leave(view);
  // Adónde se vuelve: el nivel de arriba, con el nombre que lleva en el camino.
  const back = up && { name: view.o > 1 ? tr('Otros', 'Other') : levelIn({ model, view: { ...view, ...up } }).place ?? tr('todo', 'everything'), change: up };
  const shape = { view, marked: mark?.id ?? null, money };
  const canEnter = [...parts.values()].some((part) => part.into);
  const waysIn = [...(canEnter ? [tr('su flecha', 'its arrow')] : []), ...(tileSets.some((set) => set.into) ? [tr('un título', 'a title')] : [])].join(tr(' o ', ' or '));
  const rows = (
    <>
      <Rows view={view} off={view.off} items={sets === 'group' ? listInGroups(view, items, list, money) : inClasses(view, by) ? listInClasses(model, view, list, money) : list} />
      <HiddenNote amounts={items.map((item) => ({ id: item.id, amount: item.total }))} off={view.off} money={money} />
      <EmptyNote empty={empty} />
    </>
  );

  return (
    <>
      <Title note={<>{tr('Gasto', 'Spending')} {ofPeriod(period)}.</>}>
        {place ? `${place}:` : tr('Has gastado', 'You spent')} {money.short(total)}
      </Title>
      <div className="controls">
        <Trail view={view} model={model} />
        <div className="choices">
          <ByChoice {...level} />
          <Segmented
            label={tr('Forma', 'Shape')}
            options={[{ value: '', text: tr('Barras', 'Bars') }, { value: 'donut', text: tr('Anillo', 'Donut') }, { value: 'map', text: tr('Mosaico', 'Mosaic') }]}
            value={form}
            onChange={(v) => go({ v, o: 0, off: view.off.filter((id) => !isOthers(id)), ...(view.det.startsWith('other') && { det: '', dr: '' }) })}
          />
        </div>
      </div>

      {items.length === 0 ? (
        <p>{tr('No hay gastos con estos filtros.', 'There is no spending with these filters.')}</p>
      ) : (
        <div className="split">
          <ChartOrTable
            id="reparto"
            view={view}
            chart={
              form === '' ? (
                rows
              ) : visible.length === 0 ? (
                NOTHING_LEFT
              ) : form === 'donut' ? (
                <Ring label={tr('Anillo con el reparto del gasto', 'Donut with the spending breakdown')} parts={[...parts.values()]} {...shape} back={back} />
              ) : (
                <Mosaic label={tr('Mosaico con el reparto del gasto', 'Mosaic with the spending breakdown')} sets={tileSets} {...shape} />
              )
            }
            head={[BY_NAMES[by], ...(isAround ? [around] : []), tr('Gasto', 'Spending'), tr('Parte', 'Share')]}
            rows={visible.map((item) => [
              <Cell level={item.level}>{item.name}</Cell>, ...(isAround ? [withinOf(item) ?? ''] : []), money.full(item.total), percent(shareOf(item.total, amounts) ?? 0),
            ])}
          >
            <p className="muted">
              {form === '' && tr('Pulsa un nombre para ver su detalle. El cuadro de color lo quita.', 'Select a name for its details. The coloured square removes it.')}
              {form === 'map' && tr(`Pulsa un cuadro para ver su detalle${waysIn && `, o ${waysIn} para entrar`}.`, `Select a tile for its details${waysIn && `, or ${waysIn} to go into it`}.`)}
              {form === 'donut' && tr(`Pulsa un color para ver su detalle${canEnter ? ', o un nombre para entrar' : ''}.`, `Select a colour for its details${canEnter ? ', or a name to go into it' : ''}.`)}
            </p>
          </ChartOrTable>
          <div>
            {form !== '' && rows}
            <h2>{tr('Los gastos más grandes', 'Biggest expenses')}</h2>
            <Lines key={view.l + view.g + view.c} list={biggest.slice(0, 100)} first={form === '' ? BIGGEST : 5} today={model.today} amount={(line) => money.full(line.amount)} />
            <AllMovements view={view} place={place} />
          </div>
        </div>
      )}

      {(inFavor.length > 0 || (place === null && model.settings.aside.length > 0)) && (
        <div className="cards">
          {inFavor.length > 0 && (
            <Card title={tr('Más entradas que gasto', 'More coming in than going out')} note={tr(`Reembolsos y devoluciones. No salen en el gráfico, pero restan: el gasto queda en ${money.short(total)}.`, `Refunds and returns. They are not in the chart, but they count: spending comes down to ${money.short(total)}.`)}>
              <Rows
                view={view}
                items={inClasses(view, by) ? classRows(model, favor, null) : favor}
              />
            </Card>
          )}
          {place === null && <Aside {...props} />}
        </div>
      )}
    </>
  );
}

// Cuántas cosas hay dentro de cada parte: «14 categorías».
function countInside(spending: Flow[], by: By, rest: number): Map<string, string> {
  const words: Record<By, [string, string]> = {
    class: [tr('clase', 'class'), tr('clases', 'classes')], group: [tr('grupo', 'group'), tr('grupos', 'groups')], category: [tr('categoría', 'category'), tr('categorías', 'categories')], payee: [tr('beneficiario', 'payee'), tr('beneficiarios', 'payees')],
  };
  const counts = new Map([[OTHER, plural(rest, ...words[by])]]);
  const inner = by === 'class' ? 'group' : by === 'group' ? 'category' : null;
  if (!inner) return counts;
  const inside = new Map<string, Set<string>>();
  for (const flow of spending) inside.set(idOf(flow, by), (inside.get(idOf(flow, by)) ?? new Set()).add(idOf(flow, inner)));
  for (const [id, set] of inside) if (id !== NONE) counts.set(id, plural(set.size, ...words[inner]));
  return counts;
}

function seriesRow(item: Breakdown['series'][number], amounts: number[], paint: (slot: number | null) => string, money: Money, level: Level, off: string[]): RowItem {
  return {
    id: item.id,
    name: item.name,
    amount: item.total,
    color: paint(item.color),
    level,
    value: off.includes(item.id) ? money.short(item.total) : <WithShare amount={item.total} amounts={amounts} money={money} />,
  };
}

// Dato de una tabla que abre el panel.
export const Cell = ({ level, scope, children }: { level: Level; scope?: Period; children: React.ReactNode }) => (
  <button type="button" className="cell" onClick={() => openDetail([level], scope)}>{children}</button>
);

// Lo que se ha puesto aparte del gasto en los ajustes (AJU-1).
export function Aside({ model, view, money, flows, period }: SectionProps) {
  const rows = asideGroups(model, flows, period);
  if (rows.length === 0) return null;
  return (
    <Card title={tr('Aparte del gasto', 'Set aside')} note={tr('No cuenta en los totales. El acumulado es desde el principio: en un préstamo, lo que falta por devolver.', 'Not counted in the totals. The running total goes back to the beginning: for a loan, what is still owed.')}>
      <Rows
        view={view}
        items={classRows(
          model,
          rows.map((row) => ({
            id: row.id,
            name: row.name,
            note: tr(`Acumulado: ${money.short(row.ever)}`, `Running total: ${money.short(row.ever)}`),
            amount: row.total,
            color: row.total < 0 ? 'var(--good)' : 'var(--muted)',
            level: { kind: 'group', id: row.id },
            value: money.short(row.total),
          })),
          money.short,
        )}
      />
      <p>
        <a href={linkTo(view, { ...LOCAL, s: 'ajustes', tab: 'own' })}>{tr('Cambiar qué va aparte', 'Change what is set aside')}</a>
      </p>
    </Card>
  );
}

// ---------- Evolución ----------

function Evolution(props: SectionProps) {
  const { model, view, money, inside, slots, period } = props;
  const theme = useTheme();
  const level = useLevel(props);
  const { by, path, place } = level;
  const lines = view.v === 'lines';
  const share = view.pct === 1;

  const byDay = slots[0]!.id.length === 10;
  const { series: found, empty, until } = useSeries(props);
  const series = useMemo(() => arranged(model, view, by, found), [model, found, view.l, by]);
  const visible = useMemo(() => series.filter((item) => !view.off.includes(item.id)), [series, view.off]);
  const mark = useMark(props, by);
  const option = useMemo(() => spendingOption(slots, visible, { lines, share }, mark, theme, money), [slots, visible, lines, share, mark, theme, money]);
  // Se compara el total de lo que se ve. En líneas o en porcentaje no está dibujado, y se dice.
  const compare = useMemo(() => {
    const total = totals(visible, slots.length);
    const drawn = !lines && !share;
    return compareSlots(slots, total, inMoney(money, -1), { today: model.today, what: drawn ? '' : 'Total', grows: true, heights: drawn ? total : null, columns: !lines });
  }, [visible, slots, lines, share, money, model]);
  const inPath = useMemo(() => sumBySlot(spendingIn(inside, path), slots.map((slot) => slot.id)), [inside, path, slots]);
  const amounts = visible.map((item) => item.total);
  const rows = series.map((item) => seriesRow(item, amounts, paintOf(theme, view), money, levelOf(by, until, item.id), view.off));

  // Lo que no ha terminado, o está cortado por las fechas elegidas, no entra en la media.
  const complete = inPath.filter((_, index) => !slots[index]!.cut && (byDay ? slots[index]!.to <= model.today : slots[index]!.to < model.today));

  return (
    <>
      <Title
        note={
          <>
            {complete.length > 0 &&
              `${byDay ? `${tr('Media de', 'Average of')} ${plural(complete.length, tr('día', 'day'), tr('días', 'days'))}` : complete.length === 1 ? tr('En el único mes completo', 'In the only complete month') : tr(`Media de los ${complete.length} meses completos`, `Average of the ${complete.length} complete months`)}. `}
            {tr('En total,', 'In total,')} {money.short(sum(inPath))} {ofPeriod(period)}.<CutNote slots={slots} />
          </>
        }
      >
        {place ? `${place}: ` : tr('Gastas ', 'You spend ')}
        {complete.length > 0 ? `${money.short(Math.round(sum(complete) / complete.length))} ${tr(byDay ? 'al día' : 'al mes', byDay ? 'a day' : 'a month')}` : money.short(sum(inPath))}
      </Title>
      <div className="controls">
        <Trail view={view} model={model} />
        <div className="choices">
          <ByChoice {...level} />
          <Segmented label={tr('Forma', 'Shape')} options={[{ value: '', text: tr('Barras', 'Bars') }, { value: 'lines', text: tr('Líneas', 'Lines') }]} value={lines ? 'lines' : ''} onChange={(v) => go({ v })} />
          <Segmented
            label={tr('Medida', 'Measure')}
            options={[{ value: 0, text: tr('Importe', 'Amount') }, { value: 1, text: '%', label: tr('Porcentaje de cada barra', 'Percentage of each bar') }]}
            value={view.pct}
            onChange={(pct) => go({ pct })}
          />
        </div>
      </div>

      {series.length === 0 ? (
        <p>{tr('No hay gastos con estos filtros.', 'There is no spending with these filters.')}</p>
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
                  label={tr(`${lines ? tr('Líneas', 'Lines') : 'Barras apiladas'} con el gasto de cada ${byDay ? 'día' : 'mes'}`, `${lines ? 'Lines' : 'Stacked bars'} with the spending of each ${byDay ? 'day' : 'month'}`)}
                  option={option}
                  compare={compare}
                  onClick={({ index, series: id }) => openDetail([id === '' ? { kind: 'out', id: '' } : levelOf(by, until, id)], datesOf(slots[index]!))}
                />
              )
            }
            head={[byDay ? tr('Día', 'Day') : tr('Mes', 'Month'), ...visible.map((item) => <>{item.name}{item.klass && <small>{item.klass}</small>}</>), 'Total']}
            rows={slots
              .map((slot, index) => {
                const values = visible.map((item) => item.values[index]!);
                const text = (amount: number): string => (share ? percent(shareOf(amount, values) ?? 0) : money.full(amount));
                return [
                  slotShort(slot),
                  ...visible.map((item, position) =>
                    values[position] === 0 ? text(0) : <Cell level={levelOf(by, until, item.id)} scope={datesOf(slot)}>{text(values[position]!)}</Cell>,
                  ),
                  money.full(sum(values)),
                ];
              })
              .reverse()}
          >
            <p className="muted">{tr('Pulsa un color para ver su detalle, o la columna para verla entera.', 'Select a colour for its details, or the column to see all of it.')} <CompareHint compare={compare} byDay={byDay} /></p>
          </ChartOrTable>
          <div>
            <Rows view={view} off={view.off} items={inClasses(view, by) ? listInClasses(model, view, rows, money) : rows} />
            <HiddenNote amounts={series.map((item) => ({ id: item.id, amount: item.total }))} off={view.off} money={money} />
            <EmptyNote empty={empty} />
            <AllMovements view={view} place={place} />
          </div>
        </div>
      )}
    </>
  );
}

export const datesOf = ({ from, to }: Period): Period => ({ from, to });

// ---------- Comparar ----------

function Comparison(props: SectionProps) {
  const { model, view, money, flows, period } = props;
  const level = useLevel(props);
  const { by, path, place } = level;
  const compared = useMemo(() => comparison(period, view.cmp, model.span, model.today), [period, view.cmp, model]);
  const rows = useMemo((): (Difference & { klass?: string })[] => {
    const found = compared ? comparePeriods(model, flows, path, by, compared.now, compared.before) : [];
    return inClasses(view, by) ? withClass(model, found, (row) => row.now) : found;
  }, [model, flows, path, by, compared]);
  const now = sum(rows.map((row) => row.now));
  const before = sum(rows.map((row) => row.before));
  const verb = compared?.ongoing ? tr('Llevas gastado', 'So far you have spent') : tr('Gastaste', 'You spent');
  const items = rows.map((row): RowItem => ({
    id: row.id,
    name: row.name,
    note: tr(`Antes, ${money.short(row.before)}`, `Before, ${money.short(row.before)}`),
    amount: row.now,
    color: row.now < 0 ? 'var(--good)' : 'var(--data)',
    level: { kind: by, id: row.id },
    value: (
      <>
        {money.short(row.now)} <Change amount={row.change} money={money} good={row.change <= 0} />
      </>
    ),
  }));

  return (
    <>
      <Title
        note={
          compared === null
            ? tr(
                `No hay datos de ${view.cmp === 'year' ? 'las mismas fechas del año pasado' : 'un periodo anterior igual de largo'}. Elige unas fechas más recientes o más cortas.`,
                `There is no data for ${view.cmp === 'year' ? 'the same dates last year' : 'an earlier period of the same length'}. Choose more recent or shorter dates.`,
              )
            : `${money.short(now)} ${inPeriodText(period)}, ${tr('frente a', 'compared with')} ${money.short(before)}${compared.ongoing ? ` ${tr('hasta el', 'up to')} ${shortDate(compared.before.to)}` : ''}.`
        }
      >
        {place && `${place}: `}
        {compared === null
          ? place ? tr('sin comparación', 'nothing to compare') : tr('Sin comparación', 'Nothing to compare')
          : now === before
            ? `${place ? verb.toLowerCase() : verb} ${tr('lo mismo que', 'the same as')} ${inPeriodText(compared.other)}`
            : `${place ? '' : `${verb} `}${money.short(Math.abs(now - before))} ${now > before ? tr('más que', 'more than') : tr('menos que', 'less than')} ${inPeriodText(compared.other)}`}
      </Title>
      <div className="controls">
        <Trail view={view} model={model} />
        <div className="choices">
          <ByChoice {...level} />
          <Segmented
            label={tr('Comparar con', 'Compare with')}
            options={[{ value: '', text: tr('Periodo anterior', 'Previous period') }, { value: 'year', text: tr('Año pasado', 'Last year') }]}
            value={view.cmp}
            onChange={(cmp) => go({ cmp })}
          />
        </div>
      </div>
      {compared && rows.length === 0 && <p>{tr('No hay gastos con estos filtros en ninguno de los dos periodos.', 'There is no spending with these filters in either period.')}</p>}
      {compared && rows.length > 0 && (
        <div className="split">
          <ChartOrTable
            id="comparar"
            view={view}
            chart={<Rows view={view} items={inClasses(view, by) ? classRows(model, items, money.short) : items} />}
            head={[BY_NAMES[by], ...classColumn(rows[0]!.klass && tr('Clase', 'Class')), periodText(compared.other), periodText(period), tr('Diferencia', 'Difference')]}
            rows={rows.map((row) => [<Cell level={{ kind: by, id: row.id }}>{row.name}</Cell>, ...classColumn(row.klass), money.full(row.before), money.full(row.now), money.full(row.change)])}
          >
            <p className="muted">{tr('De lo que más gastas ahora a lo que menos. La flecha dice cuánto ha cambiado.', 'From what you spend the most on now to the least. The arrow says how much it changed.')}</p>
          </ChartOrTable>
          <div>
            <h2>{tr('Los dos periodos', 'Both periods')}</h2>
            <Rows
              view={view}
              items={[
                { id: 'now', name: capital(periodText(period)), amount: now, color: 'var(--data)', value: money.short(now) },
                {
                  id: 'before', name: capital(periodText(compared.other)), amount: before, color: 'var(--muted)', value: money.short(before),
                  note: compared.ongoing && `${tr('Hasta el', 'Up to')} ${shortDate(compared.before.to)}`,
                },
              ]}
            />
          </div>
        </div>
      )}
    </>
  );
}

const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

// ---------- Calendario ----------

const WEEK = tr(
  ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'],
  ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
);
const WEEK_LETTERS = tr(['L', 'M', 'X', 'J', 'V', 'S', 'D'], ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
const TOP_DAYS = 6;

function Calendar(props: SectionProps) {
  const { model, view, money, flows, month } = props;
  const { path, place } = useLevel(props);
  const days = useMemo(() => dailySpending(flows, path, month), [flows, path, month]);
  const largest = Math.max(1, ...days);
  const [year, number] = month.split('-').map(Number) as [number, number];
  // Lunes es 0.
  const start = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
  const passed = Math.min(lastComparableDay(model, month), days.length);
  const withSpending = days.filter((amount) => amount > 0).length;
  const dayOf = (index: number): Period => {
    const day = `${month}-${String(index + 1).padStart(2, '0')}`;
    return { from: day, to: day };
  };
  const all: Level = { kind: 'out', id: '' };
  const top = days.map((amount, index) => ({ amount, index })).filter((day) => day.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, TOP_DAYS);

  return (
    <>
      <Title
        note={
          <>
            {money.short(sum(days))} {tr('en total.', 'in total.')} {plural(withSpending, tr('día con gasto', 'day with spending'), tr('días con gasto', 'days with spending'))} {tr('y', 'and')} {passed - withSpending} {tr('sin gasto', 'without')}.<OneMonth {...props} />
          </>
        }
      >
        {place ? `${place} ${tr('en', 'in')} ` : tr('Gastos de ', 'Spending in ')}{longMonth(month)}{tr(', día a día', ', day by day')}
      </Title>
      <div className="controls">
        <Trail view={view} model={model} />
      </div>
      <div className="split">
        <ChartOrTable
          id="calendario"
          view={view}
          chart={
            <div className="calendar">
              {WEEK_LETTERS.map((letter, index) => (
                <span key={index} className="weekday" aria-label={WEEK[index]}>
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
                    aria-pressed={isOpen(view, [all], dayOf(index))}
                    aria-label={`${WEEK[(start + index) % 7]} ${day}: ${money.full(amount)}`}
                    onClick={() => openDetail([all], dayOf(index))}
                  >
                    <span>{day}</span>
                    <small>{amount !== 0 && money.short(amount)}</small>
                  </button>
                );
              })}
            </div>
          }
          head={[tr('Día', 'Day'), tr('Gasto', 'Spending')]}
          rows={days.slice(0, passed).map((amount, index) => [String(index + 1), amount === 0 ? money.full(0) : <Cell level={all} scope={dayOf(index)}>{money.full(amount)}</Cell>])}
        >
          <p className="muted">{tr('Cuanto más intenso, más gasto. Pulsa un día para ver sus gastos.', 'The stronger the colour, the more you spent. Select a day to see its spending.')}</p>
        </ChartOrTable>
        {top.length > 0 && (
          <div>
            <h2>{tr('Los días de más gasto', 'Days with the most spending')}</h2>
            <Rows
              view={view}
              items={top.map(({ amount, index }) => ({
                id: String(index), name: `${capital(WEEK[(start + index) % 7]!)} ${longDate(dayOf(index).from).replace(/( de)? \d+$/, '')}`,
                amount, color: 'var(--data)', value: money.short(amount), level: all, scope: dayOf(index),
              }))}
            />
          </div>
        )}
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
      <Title
        note={
          <>
            {all.length === 0
              ? tr(`YNAB no tiene nada asignado en ${longMonth(month)}.`, `YNAB has nothing assigned in ${longMonth(month)}.`)
              : `${tr('En', 'In')} ${longMonth(month)}: ${money.short(sum(all.map((row) => row.assigned)))} ${tr('asignados y', 'assigned and')} ${money.short(sum(all.map((row) => row.spent)))} ${tr('gastados', 'spent')}.${
                  missing > 0 ? tr(` Faltan ${money.short(missing)} para cubrir las excedidas.`, ` ${money.short(missing)} more would cover the overspent ones.`) : ''
                }`}
            {view.xa.length > 0 && tr(' El filtro de cuentas no afecta al plan.', ' The account filter does not affect the plan.')}
            <OneMonth {...props} />
          </>
        }
      >
        {all.length === 0
          ? tr('Sin datos del plan', 'No plan data')
          : exceeded.length === 0
            ? tr('Ninguna categoría excedida', 'No overspent categories')
            : plural(exceeded.length, tr('categoría excedida', 'overspent category'), tr('categorías excedidas', 'overspent categories'))}
      </Title>
      <div className="controls">
        <Trail view={view} model={model} />
      </div>
      {all.length > 0 && (
        <ChartOrTable
          id="plan"
          view={view}
          chart={
            <div className="cards">
              {exceeded.length > 0 && (
                <Card title={tr('Excedidas', 'Overspent')} note={tr('Su disponible está en negativo.', 'Their available amount is negative.')}>
                  <PlanRows rows={exceeded} {...props} />
                </Card>
              )}
              {rest.length > 0 && (
                <Card title={tr('Con saldo', 'With money left')} note={tr('De mayor a menor gasto.', 'From most to least spending.')}>
                  <PlanRows rows={rest} {...props} />
                </Card>
              )}
            </div>
          }
          head={[tr('Categoría', 'Category'), tr('Asignado', 'Assigned'), tr('Gastado', 'Spent'), tr('Disponible', 'Available')]}
          rows={all.map((row) => [
            <Cell level={{ kind: 'plan', id: row.categoryId }} scope={wholeMonths(month)}>{row.categoryName}</Cell>, money.full(row.assigned), money.full(row.spent), money.full(row.available),
          ])}
        >
          <p className="muted">{tr('El disponible incluye lo que quedó de meses anteriores, como en YNAB.', 'Available includes what was left from earlier months, as in YNAB.')}</p>
        </ChartOrTable>
      )}
    </>
  );
}

const PlanRows = ({ rows, view, money, month }: SectionProps & { rows: PlanRow[] }) => (
  <Rows
    view={view}
    items={rows.map((row) => ({
      id: row.categoryId,
      name: row.categoryName,
      note: tr(`${money.short(row.spent)} de ${money.short(row.assigned)} asignados`, `${money.short(row.spent)} of ${money.short(row.assigned)} assigned`),
      amount: row.available < 0 ? 1 : usedShare(row),
      color: row.available < 0 ? 'var(--bad)' : 'var(--data)',
      level: { kind: 'plan', id: row.categoryId },
      scope: wholeMonths(month),
      value: row.available < 0 ? <b className="bad">{tr('Excedida', 'Overspent')} {money.short(0 - row.available)}</b> : tr(`Quedan ${money.short(row.available)}`, `${money.short(row.available)} left`),
    }))}
  />
);
