// Panel lateral con el detalle de lo que se pulsa (INT-18 a INT-22). La página no cambia; en el iPhone sube desde abajo.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';

import { LOCALE, tr } from '../server/language.ts';

import { getRegister } from './api.ts';
import {
  ROOT, classNameOf, groupColors, inPeriod, nameOf, netWorth, paletteOf, progressOf, shareOf, spendingIn, sum, sumBySlot, toggle, totals,
} from './calc.ts';
import type { By, Flow, Line, Model, Path } from './calc.ts';
import { flowsOf, groupOf, innerKind, meanOf, pathTo, piecesOf, readLevels, readOthers, usualOf, yearOf } from './detail.ts';
import type { Level, LevelKind, Usual } from './detail.ts';
import { inPeriodText, longDate, longMonth, percent, periodText, shortMonth } from './format.ts';
import type { Money } from './format.ts';
import { enter, outside } from './levels.ts';
import { BY_NAMES, Change, Lines, Rows, WithShare, classRows, isSame } from './parts.tsx';
import type { SectionProps } from './parts.tsx';
import { addDays, daysIn, lastDay, monthOf, readPeriod, samePeriod, wholeMonths } from './period.ts';
import type { Period } from './period.ts';
import { Arrow } from './pieces.tsx';
import { chartSeries, drawnRange, levelIn, paintOf, tileSlot } from './sections/Gastos.tsx';
import { itemIdOf } from './sets.ts';
import { LOCAL, samePeriodAs, withPeriod } from './state.ts';
import type { View } from './state.ts';
import { useNarrow, useTheme } from './theme.ts';
import type { Theme } from './theme.ts';
import { LOAD_ERROR, useLoaded } from './useLoaded.ts';
import { backInDetail, closeDetail, go, linkTo, scopeDetail } from './useView.ts';

const CLOSING_MS = 220;
// Lo que hay que bajar el panel con el dedo para cerrarlo.
const DRAG_TO_CLOSE = 90;

export interface PanelProps extends SectionProps {
  syncedAt: string;
}

// `content` es la parte de la página que se desliza si el panel taparía lo pulsado.
export function Panel({ content, ...props }: PanelProps & { content: RefObject<HTMLElement | null> }) {
  const open = props.view.det !== '';
  // Mientras se cierra sigue enseñando lo último.
  const last = useRef(props);
  if (open) last.current = props;
  const [present, setPresent] = useState(open);
  useEffect(() => {
    if (open) return setPresent(true);
    const timer = setTimeout(() => setPresent(false), CLOSING_MS);
    return () => clearTimeout(timer);
  }, [open]);

  const box = useRef<HTMLElement>(null);
  useRoom(box, content, open, `${props.view.det} ${props.view.dr}`);
  useFocus(box, open, props.view.det);
  const drag = useDrag(box, open);
  const narrow = useNarrow();
  if (!open && !present) return null;
  const { view } = last.current;
  return (
    <>
      {narrow && <div className={open ? 'shade' : 'shade closing'} onClick={closeDetail} />}
      <aside ref={box} className={open ? 'panel' : 'panel closing'} role="dialog" aria-labelledby="panel-name">
        <div className="grab" {...drag} />
        <Detail key={view.det} {...last.current} />
      </aside>
    </>
  );
}

// ---------- Comportamiento ----------

// El foco va al título del detalle, y al cerrar vuelve a lo que se pulsó.
function useFocus(box: RefObject<HTMLElement | null>, open: boolean, levels: string): void {
  const opener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) {
      if (box.current?.contains(document.activeElement) || document.activeElement === document.body) opener.current?.focus({ preventScroll: true });
      opener.current = null;
      return;
    }
    const active = document.activeElement as HTMLElement;
    if (!box.current!.contains(active) && active !== document.body) opener.current = active;
    box.current!.querySelector<HTMLElement>('.panel-name')!.focus({ preventScroll: true });
  }, [open, levels]);

  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) closeDetail();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open]);
}

// Último sitio pulsado en la página.
let pressed: { target: Element; x: number } | null = null;
document.addEventListener('pointerdown', ({ target, clientX }) => (pressed = { target: target as Element, x: clientX }), true);

const GAP = 24;

// Si el panel taparía lo que se ha pulsado, la página se desliza lo justo para que se siga viendo, y vuelve al cerrar.
// En las pantallas de dos columnas no hace falta: el gráfico está siempre a la izquierda.
function useRoom(box: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>, open: boolean, shown: string): void {
  const shift = useRef(0);
  useLayoutEffect(() => {
    const page = content.current!;
    const set = (next: number) => {
      shift.current = next;
      page.style.translate = next === 0 ? '' : `${0 - next}px 0`;
    };
    if (!open || innerWidth <= 768) return set(0);
    const block = pressed && page.contains(pressed.target) ? pressed.target.closest('.card, article, .split > div, .hero > div, .figures > *') : null;
    if (!block) return;
    if (innerWidth > 992 && block.matches('.split > div:last-child')) return set(0);
    const edge = document.documentElement.clientWidth - box.current!.offsetWidth - GAP;
    const { right, width } = block.getBoundingClientRect();
    const fits = width <= edge - page.parentElement!.getBoundingClientRect().left;
    // Lo que no cabe entero se mueve solo hasta que se vea el punto pulsado.
    const needed = (fits ? right : Math.min(right, pressed!.x + 120)) + shift.current;
    set(Math.max(0, Math.round(needed - edge)));
  }, [open, shown]);
}

// En el iPhone, el panel se cierra bajándolo por el tirador.
function useDrag(box: RefObject<HTMLElement | null>, open: boolean) {
  const start = useRef<number | null>(null);
  const move = (distance: number) => (box.current!.style.translate = distance > 0 ? `0 ${distance}px` : '');
  useLayoutEffect(() => {
    if (!open && box.current) move(0);
  }, [open]);
  return {
    onPointerDown: (event: ReactPointerEvent) => {
      start.current = event.clientY;
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: ReactPointerEvent) => start.current !== null && move(event.clientY - start.current),
    onPointerUp: (event: ReactPointerEvent) => {
      const distance = start.current === null ? 0 : event.clientY - start.current;
      start.current = null;
      if (distance > DRAG_TO_CLOSE) closeDetail();
      else move(0);
    },
    onPointerCancel: () => {
      start.current = null;
      move(0);
    },
  };
}

// ---------- Contenido ----------

interface DetailProps extends PanelProps {
  levels: Level[];
  scope: Period;
  base: Path;
  color: string;
  // Movimientos que se ven en la página.
  seen: Flow[];
}

function Detail(props: PanelProps) {
  const { model, view, period, month, flows, inside } = props;
  const theme = useTheme();
  // El Resumen es de un solo mes.
  const seen = useMemo(() => (view.s === '' ? inPeriod(flows, wholeMonths(month)) : inside), [view.s, flows, month, inside]);
  const levels = useMemo(() => readLevels(view.det), [view.det]);
  const { kind } = levels.at(-1)!;
  const chosen = useMemo(() => readPeriod(view.dr), [view.dr]);
  const scope = chosen ?? (kind === 'plan' ? wholeMonths(month) : period);
  const base = useMemo(() => (view.s === 'gastos' ? { klass: view.l, group: view.g, category: view.c, payee: '' } : ROOT), [view.s, view.l, view.g, view.c]);
  const color = useMemo(() => colorFor(theme, model, view, base, levels, seen), [theme, model, view, base, levels, seen]);
  const { id } = levels.at(-1)!;
  // De qué clase es un grupo, o de qué grupo son unos «Otros».
  const around = kind === 'group' ? classNameOf(model, id) : kind === 'other' && readOthers(id).group !== '' ? nameOf(model, 'group', readOthers(id).group) : '';
  const inner = { ...props, levels, scope, base, color, seen };
  const Body = kind === 'plan' ? PlanDetail : kind === 'worth' ? WorthDetail : kind === 'account' ? AccountDetail : FlowDetail;
  return (
    <>
      <div className="panel-bar">
        {levels.length > 1 ? (
          <button type="button" onClick={() => backInDetail(levels, chosen ?? undefined)}>
            <Arrow back /> {nameFor(model, levels.slice(0, -1), scope)}
          </button>
        ) : (
          <span />
        )}
        <button type="button" className="round" aria-label={tr('Cerrar el detalle', 'Close the details')} onClick={closeDetail}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div className="panel-body">
        <p id="panel-name" className="panel-name" tabIndex={-1}>
          <i style={{ background: color }} />
          <span>
            {nameFor(model, levels, scope)}
            {around && <small>{around}</small>}
          </span>
        </p>
        <Body {...inner} />
      </div>
      <Foot {...inner} chosen={chosen} />
    </>
  );
}

// Con muchas, los movimientos quedarían demasiado abajo.
const FEW = 6;

const isBy = (kind: LevelKind): kind is By => kind in BY_NAMES;

function nameFor(model: Model, levels: Level[], scope: Period): string {
  const { kind, id } = levels.at(-1)!;
  if (isBy(kind)) return nameOf(model, kind, id);
  if (kind === 'payer') return nameOf(model, 'payee', id);
  if (kind === 'plan') return model.plan.find((row) => row.categoryId === id)?.categoryName ?? tr('Ya no existe', 'No longer exists');
  if (kind === 'account') return model.accounts.find((account) => account.id === id)?.name ?? tr('Ya no existe', 'No longer exists');
  if (kind === 'out' && daysIn(scope) === 1) return longDate(scope.from);
  return { out: tr('Gastos', 'Spending'), in: tr('Ingresos', 'Income'), net: tr('Ahorrado', 'Saved'), worth: tr('Patrimonio', 'Net worth'), other: tr('Otros', 'Other') }[kind];
}

// El mismo color que en el gráfico. Lo que hay dentro conserva el de lo pulsado.
function colorFor(theme: Theme, model: Model, view: View, base: Path, levels: Level[], seen: Flow[]): string {
  const { kind, id } = levels.find((level) => level.kind !== 'net') ?? levels[0]!;
  if (isBy(kind)) {
    const { ids, from } = drawnRange(model, view, seen, base, kind);
    const slotOf = tileSlot(model, view, seen, base, kind);
    return paintOf(theme, view)(slotOf ? slotOf(id) : paletteOf(model, base, kind, ids.slice(from)).get(id) ?? null);
  }
  if (kind === 'other') return paintOf(theme, view)(groupColors(model, seen, base).get(readOthers(id).group) ?? null);
  if (kind === 'net') return theme.text;
  if (kind === 'in' || kind === 'payer') return theme.series[2]!;
  return kind === 'out' && view.s !== 'gastos' ? theme.series[1]! : theme.series[0]!;
}

const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

function Scope({ levels, scope, period }: DetailProps) {
  return (
    <p className="muted">
      {capital(periodText(scope))}.{' '}
      {!samePeriod(scope, period) && (
        <button type="button" className="link" onClick={() => scopeDetail(levels)}>
          {tr('Ver', 'See')} {periodText(period)}
        </button>
      )}
    </p>
  );
}

function UsualLine({ usual: { amount, change, other, until }, money, good }: { usual: Usual; money: Money; good: boolean }) {
  const usually = tr(`lo habitual${until === null ? '' : ` a día ${until}`}`, `usual${until === null ? '' : ` by day ${until}`}`);
  return (
    <p className="usual">
      {isSame(change) ? (
        `${tr('Igual que', 'Same as')} ${other ? inPeriodText(other) : usually}`
      ) : (
        <>
          <b><Change amount={change} money={money} good={good} /></b> {tr('frente a', 'compared with')} {other ? `${money.short(amount)} ${inPeriodText(other)}` : tr(usually, `the ${usually}`)}
        </>
      )}
      {!other && <span className="muted"> ({money.short(amount)})</span>}
    </p>
  );
}

// Evolución en 12 meses. Pulsar un mes cambia las fechas del panel.
function Year({ months, values, note, mean = null, ...props }: DetailProps & { months: string[]; values: number[]; note: string; mean?: number | null }) {
  const { money, scope, period, levels, color } = props;
  const [top, low] = [Math.max(0, ...values), Math.min(0, ...values)];
  const height = (amount: number): number => (amount / (top - low || 1)) * 100;
  const pick = (month: string) => {
    const next = wholeMonths(month);
    scopeDetail(levels, samePeriod(next, scope) || samePeriod(next, period) ? undefined : next);
  };
  return (
    <>
      <div className="year" role="group" aria-label={note}>
        {months.map((month, index) => {
          const value = values[index]!;
          const text = `${longMonth(month)}: ${money.short(value)}`;
          return (
            <button key={month} type="button" title={text} aria-label={text} aria-pressed={month >= monthOf(scope.from) && month <= monthOf(scope.to)} onClick={() => pick(month)}>
              <i style={{ bottom: `${height(Math.min(value, 0) - low)}%`, height: `${height(Math.abs(value))}%`, background: color }} />
              <small>{(months.length - 1 - index) % 2 === 0 && shortMonth(month)}</small>
            </button>
          );
        })}
        {mean !== null && <span className="mean" style={{ bottom: `${height(mean - low)}%` }} />}
      </div>
      <p className="muted">
        {note}
        {mean !== null && tr(`. Media, ${money.short(mean)} al mes`, `. Average, ${money.short(mean)} a month`)}.
      </p>
    </>
  );
}

function FlowDetail(props: DetailProps) {
  const { model, view, money, flows, levels, scope, base, color, seen } = props;
  const { kind } = levels.at(-1)!;
  const all = useMemo(() => {
    if (kind !== 'net') return flowsOf(model, flows, base, levels, seen);
    const spent = spendingIn(flows, ROOT).map((flow): Flow => ({ ...flow, amount: 0 - flow.amount }));
    return [...flows.filter((flow) => flow.isIncome), ...spent];
  }, [model, flows, base, levels, seen]);
  const list = useMemo(() => inPeriod(all, scope).sort((a, b) => b.amount - a.amount), [all, scope]);
  const total = sum(list.map((flow) => flow.amount));
  const usual = useMemo(() => usualOf(model, all, scope), [model, all, scope]);
  const months = useMemo(() => yearOf(model, scope), [model, scope]);
  const values = useMemo(() => sumBySlot(all, months), [all, months]);
  const isIncome = kind === 'in' || kind === 'payer';
  const isDay = kind === 'out' && daysIn(scope) === 1;
  const by = kind === 'net' ? null : innerKind(model, base, levels, scope);
  const pieces = by ? piecesOf(model, list, by) : [];
  const amounts = pieces.map((piece) => piece.amount);
  const [whole, setWhole] = useState(false);
  // Dentro de una clase no se repite su nombre.
  const inClasses = by === 'group' && (base.klass ?? '') === '' && !levels.some((level) => level.kind === 'class');
  // Los grupos salen todos: así cada clase suma lo que se ve debajo.
  const cut = !whole && !inClasses && pieces.length > FEW + 1;
  const rows = (cut ? pieces.slice(0, FEW) : pieces).map((piece) => ({
    ...piece,
    color: piece.amount < 0 ? 'var(--good)' : color,
    level: { kind: by!, id: piece.id },
    scope: readPeriod(view.dr) ?? undefined,
    value: <WithShare amount={piece.amount} amounts={amounts} money={money} />,
  }));

  return (
    <>
      <p className="big">
        {money.short(total)} <Share {...props} total={total} />
      </p>
      {!isDay && <Scope {...props} />}
      {usual && !isDay && <UsualLine usual={usual} money={money} good={isIncome || kind === 'net' ? usual.change >= 0 : usual.change <= 0} />}
      {!isDay && <Year {...props} months={months} values={values} mean={meanOf(model, months, values)} note={tr(`Últimos ${months.length} meses`, `Last ${months.length} months`)} />}
      {kind === 'net' && <NetRows {...props} />}
      {pieces.length > 0 && by && (pieces.length > 1 || by === 'category' || by === 'group') && (
        <>
          <h2>{by === 'payer' ? tr('De dónde viene', 'Where it comes from') : BY_NAMES[by]}</h2>
          <Rows
            view={view}
            inside={levels}
            items={inClasses ? classRows(model, rows, money.short) : rows}
          />
          {cut && (
            <button type="button" className="link more" onClick={() => setWhole(true)}>
              {tr('Ver los', 'Show all')} {pieces.length}
            </button>
          )}
        </>
      )}
      {kind !== 'net' && (
        <>
          <h2>
            {tr('Movimientos', 'Transactions')} <small>{list.length.toLocaleString(LOCALE)}</small>
          </h2>
          {list.length === 0 ? (
            <p className="muted">{tr('Ninguno en estas fechas.', 'None in these dates.')}</p>
          ) : (
            <Lines key={view.dr} list={list} today={model.today} amount={(line) => <Spent amount={line.amount} income={isIncome} money={money} />} />
          )}
        </>
      )}
    </>
  );
}

// Un reembolso entre los gastos se marca con «+».
const Spent = ({ amount, income = false, money }: { amount: number; income?: boolean; money: Money }) =>
  !income && amount < 0 ? <span className="good">+{money.full(0 - amount)}</span> : <>{money.full(amount)}</>;

// Qué parte es de lo que tiene alrededor: el mismo porcentaje que se ve en la fila pulsada.
function Share({ model, view, flows, levels, base, scope, seen, total }: DetailProps & { total: number }) {
  const { kind, id } = levels.at(-1)!;
  if (kind !== 'other' && kind !== 'payer' && !isBy(kind)) return null;
  const outer = levels.slice(0, -1).filter((level) => level.kind !== 'net');
  const by = kind === 'other' ? readOthers(id).by : kind;
  const path = pathTo(model, base, outer);
  // Lo que va aparte no es parte del gasto.
  if (kind === 'group' && model.settings.aside.includes(id)) return null;
  const around = outer.length > 0 ? flowsOf(model, flows, base, outer, seen) : spendingIn(flows, base);
  // En la página «Otros» es una sola parte, con sus devoluciones ya restadas.
  const { ids, until } = drawnRange(model, view, seen, base, by);
  const others = new Set(outer.length === 0 ? ids.slice(until) : []);
  const pieces = piecesOf(model, inPeriod(around, scope), by);
  const amountsOf = (inOthers: boolean): number[] => pieces.filter((piece) => others.has(piece.id) === inOthers).map((piece) => piece.amount);
  const share = shareOf(total, [...amountsOf(false), sum(amountsOf(true))]);
  if (share === null) return null;
  const { place } = levelIn({ model, view });
  const last = outer.at(-1);
  const of = kind === 'payer' ? tr('los ingresos', 'income') : last && last.kind !== 'out' ? nameFor(model, outer, scope) : path.group + (path.klass ?? '') !== '' && place ? place : null;
  return <small>{percent(share)} {of ? tr(`de ${of}`, `of ${of}`) : tr('del gasto', 'of spending')}</small>;
}

function NetRows({ model, view, flows, scope, money, levels }: DetailProps) {
  const theme = useTheme();
  const inside = inPeriod(flows, scope);
  const income = sum(inside.filter((flow) => flow.isIncome).map((flow) => flow.amount));
  const spending = sum(spendingIn(inside, ROOT).map((flow) => flow.amount));
  const dates = readPeriod(view.dr) ?? undefined;
  return (
    <>
      <h2>{tr('De dónde sale', 'Where it comes from')}</h2>
      <Rows
        view={view}
        inside={levels}
        items={[
          { id: 'in', name: tr('Ingresos', 'Income'), amount: income, color: theme.series[2]!, value: money.short(income), level: { kind: 'in', id: '' }, scope: dates },
          { id: 'out', name: tr('Gastos', 'Spending'), amount: spending, color: theme.series[1]!, value: money.short(spending), level: { kind: 'out', id: '' }, scope: dates },
        ]}
      />
      {model.settings.aside.length > 0 && <p className="muted">{tr('Lo que va aparte del gasto no cuenta aquí.', 'What is set aside does not count here.')}</p>}
    </>
  );
}

// ---------- Plan y progreso (PAT-7) ----------

function PlanDetail(props: DetailProps) {
  const { model, view, money, levels, scope } = props;
  const { id } = levels.at(-1)!;
  const month = monthOf(scope.to);
  const step = progressOf(model, id, [month])[0]!;
  const months = yearOf(model, scope);
  const list = spendingIn(model.flows, { ...ROOT, group: groupOf(model, id), category: id })
    .filter((flow) => flow.month === month)
    .sort((a, b) => b.amount - a.amount);
  const inPlan = view.s === 'gastos';
  return (
    <>
      <p className={(inPlan ? step.available : step.change) < 0 ? 'big bad' : 'big'}>
        {inPlan ? money.short(step.available) : money.signed(step.change)} <small>{inPlan ? tr('disponible', 'available') : tr(`en ${longMonth(month)}`, `in ${longMonth(month)}`)}</small>
      </p>
      {inPlan && <p className="muted">{tr('Al terminar', 'At the end of')} {longMonth(month)}{month === model.current && tr(', que aún no ha acabado', ', which is not over yet')}.</p>}
      {!inPlan && month === model.current && <p className="muted">{tr('El mes aún no ha terminado.', 'The month is not over yet.')}</p>}
      <h2>{tr('Por qué ha cambiado', 'Why it changed')}</h2>
      <ul className="sums">
        <li><span>{tr('Tenías', 'You had')}</span> <span>{money.short(step.from)}</span></li>
        <li><span>{step.assigned < 0 ? tr('Quitaste', 'You took out') : tr('Asignaste', 'You assigned')}</span> <span>{money.signed(step.assigned)}</span></li>
        <li><span>{step.spent < 0 ? tr('Entró', 'Came in') : tr('Gastaste', 'You spent')}</span> <span>{money.signed(0 - step.spent)}</span></li>
        <li><b>{step.available < 0 ? tr('Te has pasado', 'Overspent') : tr('Queda', 'Left')}</b> <b>{money.short(step.available)}</b></li>
      </ul>
      {inPlan && <Year {...props} months={months} values={progressOf(model, id, months).map((item) => item.spent)} note={tr(`Gasto de los últimos ${months.length} meses`, `Spending in the last ${months.length} months`)} />}
      <h2>
        {tr('Movimientos', 'Transactions')} <small>{list.length.toLocaleString(LOCALE)}</small>
      </h2>
      {list.length === 0 ? <p className="muted">{tr('Ninguno ese mes.', 'None that month.')}</p> : <Lines key={month} list={list} today={model.today} amount={(line) => <Spent amount={line.amount} money={money} />} />}
      {(view.xa.length > 0 || view.xc.length > 0) && <p className="muted">{tr('Los filtros no afectan al plan.', 'Filters do not affect the plan.')}</p>}
    </>
  );
}

// ---------- Patrimonio ----------

const before = (scope: Period): string => addDays(scope.from, -1);

// Saldos antes y después de las fechas del panel, y al final de cada uno de los 12 meses.
function useBalances({ model, view, scope }: DetailProps, excluded: string[]) {
  return useMemo(() => {
    const months = yearOf(model, scope);
    const end = scope.to < model.today ? scope.to : model.today;
    const accounts = netWorth(model, [before(scope), end, ...months.map(lastDay)], excluded);
    return { months, end, accounts };
  }, [model, scope, view.xa, view.off]);
}

function ChangeLine({ change, scope, money }: { change: number; scope: Period; money: Money }) {
  return (
    <p className="usual">
      {isSame(change) ? `${tr('Sin cambios', 'No change')} ${inPeriodText(scope)}` : <><b><Change amount={change} money={money} good={change >= 0} /></b> {inPeriodText(scope)}</>}
    </p>
  );
}

function WorthDetail(props: DetailProps) {
  const { view, money, levels, scope, color } = props;
  const off = view.s === 'patrimonio' ? view.off : [];
  const { months, end, accounts } = useBalances(props, [...view.xa, ...off]);
  const all = totals(accounts, months.length + 2);
  const rows = accounts
    .filter(({ values }) => values[0] !== 0 || values[1] !== 0)
    .sort((a, b) => b.values[1]! - a.values[1]!);
  return (
    <>
      <p className="big">{money.short(all[1]!)}</p>
      <p className="muted">{tr('El', 'On')} {longDate(end)}.</p>
      <ChangeLine change={all[1]! - all[0]!} scope={scope} money={money} />
      <Year {...props} months={months} values={all.slice(2)} note={tr(`Al final de cada mes, los últimos ${months.length}`, `At the end of each month, last ${months.length}`)} />
      <h2>{tr('Cuentas', 'Accounts')}</h2>
      <Rows
        view={view}
        inside={levels}
        items={rows.map(({ id, name, values }) => {
          const change = values[1]! - values[0]!;
          return {
            id, name, amount: values[1]!, color: values[1]! < 0 ? 'var(--bad)' : color,
            note: !isSame(change) && <Change amount={change} money={money} good={change >= 0} />,
            value: money.short(values[1]!), level: { kind: 'account', id } as Level, scope: readPeriod(view.dr) ?? undefined,
          };
        })}
      />
    </>
  );
}

function AccountDetail(props: DetailProps) {
  const { model, view, money, levels, scope, syncedAt } = props;
  const { id } = levels.at(-1)!;
  const { months, end, accounts } = useBalances(props, view.xa);
  const { data, failed } = useLoaded(() => getRegister(id), `${id} ${syncedAt}`);
  const values = accounts.find((account) => account.id === id)?.values ?? months.map(() => 0).concat(0, 0);
  const share = shareOf(values[1]!, accounts.map((account) => account.values[1]!));
  // Aquí entran también los traspasos, con el signo de la cuenta.
  const list = useMemo(
    () =>
      (data ?? [])
        .filter(({ date }) => date >= scope.from && date <= scope.to)
        .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
        .map(({ date, amount, payee, category, account, memo }): Line => ({ date, amount, payeeName: payee, categoryName: category, accountName: account, memo, isIncome: false })),
    [data, scope],
  );
  return (
    <>
      <p className="big">
        {money.short(values[1]!)} {share !== null && <small>{percent(share)} {tr('de lo que tienes', 'of what you own')}</small>}
      </p>
      <p className="muted">{tr('El', 'On')} {longDate(end)}.</p>
      <ChangeLine change={values[1]! - values[0]!} scope={scope} money={money} />
      <Year {...props} months={months} values={values.slice(2)} note={tr(`Saldo al final de cada mes, los últimos ${months.length}`, `Balance at the end of each month, last ${months.length}`)} />
      <h2>
        {tr('Movimientos', 'Transactions')} {data && <small>{list.length.toLocaleString(LOCALE)}</small>}
      </h2>
      {failed && <p className="bad">{LOAD_ERROR}</p>}
      {data && list.length === 0 && <p className="muted">{tr('Ninguno en estas fechas.', 'None in these dates.')}</p>}
      {list.length > 0 && (
        <Lines
          key={view.dr}
          list={list}
          today={model.today}
          amount={({ amount }) => (amount > 0 ? <span className="good">+{money.full(amount)}</span> : money.full(amount))}
        />
      )}
    </>
  );
}

// ---------- Botones de abajo ----------

function Foot(props: DetailProps & { chosen: Period | null }) {
  const { model, view, levels, chosen } = props;
  const { kind, id } = levels.at(-1)!;
  const larger = enlarge(props, chosen);
  const shown = levels.length > 1 ? null : inChart(props);
  const own = itemIdOf(levels[0]!);
  const others = shown?.filter((item) => item !== own) ?? [];
  const buttons = [
    larger && <button key="large" type="button" onClick={() => go({ ...larger, det: '', dr: '' })}>{tr('Ver en grande', 'Open in full')}</button>,
    others.some((item) => !view.off.includes(item)) && (
      <button key="only" type="button" onClick={() => go({ off: others, det: '', dr: '' })}>{tr('Dejar solo', 'Keep only this')}</button>
    ),
    shown?.includes(own) && !view.off.includes(own) && <button key="off" type="button" onClick={() => go({ off: toggle(view.off, own), det: '', dr: '' })}>{tr('Quitar', 'Remove')}</button>,
    kind === 'account' && model.accounts.some((account) => account.id === id) && (
      <a key="compare" className="button" href={linkTo(view, { ...LOCAL, s: 'ajustes', tab: 'mov', a: id })}>{tr('Comparar con YNAB', 'Compare with YNAB')}</a>
    ),
  ].filter(Boolean) as ReactNode[];
  return buttons.length > 0 && <div className="panel-foot">{buttons}</div>;
}

// Lo que se puede quitar del gráfico que está a la vista, si lo pulsado es de ahí.
function inChart(props: DetailProps): string[] | null {
  const { model, view, levels } = props;
  const { kind, id } = levels[0]!;
  if (view.s === 'patrimonio' && view.tab === '' && kind === 'account') return model.accounts.map((account) => account.id);
  if (view.s !== 'gastos' || (view.tab !== '' && view.tab !== 'evo')) return null;
  const ids = chartSeries(props).series.map((item) => item.id);
  // En el mosaico por categorías, un grupo pequeño es un solo cuadro (GAS-10).
  return kind === 'other' || kind === levelIn(props).by || (kind === 'group' && ids.includes(id)) ? ids : null;
}

// Qué cambia en la página para enseñar en grande lo del panel (INT-20). `null` si ya está o no tiene gráfico propio.
function enlarge({ model, view, base, levels }: DetailProps, chosen: Period | null): Partial<View> | null {
  const { kind, id } = levels.at(-1)!;
  const inSpending = view.s === 'gastos';
  const dates = chosen ? withPeriod(chosen, model.span) : samePeriodAs(view);
  if (kind === 'other') {
    const { group } = readOthers(id);
    if (!inSpending || levels.length > 1) return null;
    return group === '' ? { o: view.o + 1, off: [] } : enter(view, 'group', group);
  }
  if (kind === 'class' || kind === 'group' || kind === 'category' || (kind === 'plan' && model.categories.some((category) => category.id === id))) {
    const { klass = '', group, category } = pathTo(model, base, levels);
    const place = { l: klass, g: group, c: category };
    if (!inSpending) return { ...LOCAL, ...(view.s === 'patrimonio' ? {} : dates), s: 'gastos', ...place };
    return { ...place, tab: view.tab === 'cal' || view.tab === 'plan' ? '' : view.tab, by: outside(view), o: 0, off: [] };
  }
  if (kind === 'out') return inSpending ? null : { ...LOCAL, ...dates, s: 'gastos' };
  if (kind === 'in' || kind === 'net') return view.s === 'flujo' ? null : { ...LOCAL, s: 'flujo' };
  return kind === 'worth' && view.s !== 'patrimonio' ? { ...LOCAL, s: 'patrimonio' } : null;
}
