// Piezas que comparten varias secciones.

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

import { LOCALE, tr } from '../server/language.ts';

import {
  NONE, byClassAmount, className, classIdOf, classNameOf, classesOf, nameOf, shareOf, sum, toggle,
} from './calc.ts';
import type { By, Flow, Line, Model, Path } from './calc.ts';
import { DateFilter, LengthFilter } from './DatePicker.tsx';
import { readLevels } from './detail.ts';
import type { Level } from './detail.ts';
import { percent, plural, shortDate } from './format.ts';
import type { Money } from './format.ts';
import { outermost, outside } from './levels.ts';
import type { Mark } from './options.ts';
import { readPeriod } from './period.ts';
import type { Period, Slot } from './period.ts';
import { categoryList, chipsOf, exclusionsOf, flatList, marksOf } from './pick.ts';
import type { PickPart } from './pick.ts';
import { PickMenu } from './PickMenu.tsx';
import { Arrow, Segmented } from './pieces.tsx';
import { lengthOf, withPeriod } from './state.ts';
import type { View } from './state.ts';
import { isCalm } from './theme.ts';
import { go, isOpen, linkTo, openDetail } from './useView.ts';

export interface Context {
  model: Model;
  view: View;
  money: Money;
  // Fechas elegidas.
  period: Period;
  // Último mes de esas fechas: lo que enseñan las vistas de un solo mes.
  month: string;
}

export interface SectionProps extends Context {
  // Filtrados por cuenta y categoría, de todas las fechas.
  flows: Flow[];
  // Los mismos, solo de las fechas elegidas.
  inside: Flow[];
  // Lo que se dibuja: días o meses (INT-17).
  slots: Slot[];
}

export const pathOf = (view: View): Path => ({ klass: view.l, group: view.g, category: view.c, payee: view.p });

// ---------- Título ----------

// Con sitio reservado para dos líneas: lo de debajo no se mueve al cambiar de pestaña (INT-23).
export const Title = ({ note, children }: { note: ReactNode; children: ReactNode }) => (
  <div className="title">
    <h1>{children}</h1>
    <p className="muted lead-small">{note}</p>
  </div>
);

// ---------- Pestañas ----------

export function Tabs({ label, tabs }: { label: string; tabs: { name: string; href: string; current: boolean }[] }) {
  const bar = useRef<HTMLElement>(null);
  const current = tabs.findIndex((tab) => tab.current);
  // En el móvil no caben todas: la elegida queda a la vista.
  useEffect(() => {
    const [box, link] = [bar.current!, bar.current!.children[current] as HTMLElement];
    box.scrollLeft = link.offsetLeft - box.offsetLeft - (box.clientWidth - link.offsetWidth) / 2;
  }, [current]);
  return (
    <nav ref={bar} className="tabs" aria-label={label}>
      {tabs.map((tab) => (
        <a key={tab.name} href={tab.href} aria-current={tab.current ? 'page' : undefined}>
          {tab.name}
        </a>
      ))}
    </nav>
  );
}

// ---------- Filtros globales ----------

// Dónde acaba lo que en el móvil queda por encima de la fecha (INT-28). En el ordenador es 0: no hay nada escondido.
export function pageStart(): number {
  const more = document.querySelector<HTMLElement>('.over .more');
  return more ? more.offsetTop + more.offsetHeight : 0;
}

// Con `datesOnly` no se ofrecen cuentas ni categorías, y en el móvil no se esconde nada.
export function FilterBar({ context, datesOnly = false }: { context: Context; datesOnly?: boolean }) {
  const { model, view, period } = context;
  const accounts = useMemo(() => accountList(model), [model]);
  const categories = useMemo(() => filterList(model), [model]);
  const under = useScrolledUnder();
  return (
    <div className={datesOnly ? 'filters' : 'filters over'}>
      <div className={under ? 'dateline under' : 'dateline'}>
        <DateFilter period={period} span={model.span} today={model.today} onChange={(next) => go({ ...withPeriod(next, model.span), dr: '' })} />
        {!datesOnly && <FiltersButton active={view.xa.length + view.xc.length > 0} />}
      </div>
      <div className="more">
        <LengthFilter length={view.r === '' ? lengthOf(view) : -1} onChange={(n) => go({ n, r: '', dr: '' })} />
        {!datesOnly && (
          <>
            <PickMenu title={tr('Cuentas', 'Accounts')} noun={tr('cuenta', 'account')} parts={accounts} marked={marksOf(accounts, view.xa)} onDone={(marked) => go({ xa: exclusionsOf(accounts, marked) })} />
            <PickMenu
              title={tr('Categorías', 'Categories')}
              noun={tr('categoría', 'category')}
              searchable
              parts={categories}
              marked={marksOf(categories, view.xc)}
              onDone={(marked) => go({ xc: exclusionsOf(categories, marked) })}
            />
          </>
        )}
      </div>
      {!datesOnly && <ActiveFilters view={view} accounts={accounts} categories={categories} />}
    </div>
  );
}

// En el móvil, si hay algo pasando por debajo de la fecha.
function useScrolledUnder(): boolean {
  const [under, setUnder] = useState(false);
  useEffect(() => {
    const look = () => {
      const start = pageStart();
      setUnder(start > 0 && window.scrollY > start + 2);
    };
    window.addEventListener('scroll', look, { passive: true });
    return () => window.removeEventListener('scroll', look);
  }, []);
  return under;
}

// Las cuentas que nunca han tenido dinero no se ofrecen.
const accountList = (model: Model): PickPart[] => flatList(model.accounts.filter((account) => Object.keys(account.changes).length > 0));

const filterList = (model: Model): PickPart[] =>
  categoryList(model, model.filterable.groups.map(({ id, short }) => ({ id, name: short })), model.filterable.categories);

// En el móvil, lleva a los filtros que quedan por encima, y de vuelta (INT-31).
const FiltersButton = ({ active }: { active: boolean }) => (
  <button
    type="button"
    className="round only-narrow"
    aria-label={active ? tr('Ver los filtros. Hay alguno puesto', 'See the filters. Some are on') : tr('Ver los filtros', 'See the filters')}
    onClick={() => {
      const start = pageStart();
      window.scrollTo({ top: window.scrollY < start - 8 ? start : 0, behavior: isCalm() ? 'auto' : 'smooth' });
    }}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16M7 12h10M10 17h4" />
    </svg>
    {active && <i className="dot" />}
  </button>
);

// Un apartado de un menú con el nombre de su clase, si la hay.
export const MenuPart = ({ name, children }: { name: string; children: ReactNode }) => (
  <div role="group" aria-label={name || undefined}>
    {name && <b className="menu-heading" aria-hidden="true">{name}</b>}
    {children}
  </div>
);

// Dice qué se está viendo, y deja quitarlo (INT-6, INT-30).
function ActiveFilters({ view, accounts, categories }: { view: View; accounts: PickPart[]; categories: PickPart[] }) {
  const chips = [
    ...chipsOf(accounts, view.xa, tr('cuentas', 'accounts')).map(({ text, excluded }) => ({ text, remove: () => go({ xa: excluded }) })),
    ...chipsOf(categories, view.xc, tr('categorías', 'categories')).map(({ text, excluded }) => ({ text, remove: () => go({ xc: excluded }) })),
  ];
  if (chips.length === 0 && view.r === '') return null;
  return (
    <ul className="chips" aria-label={tr('Filtros activos', 'Active filters')}>
      {chips.map(({ text, remove }) => (
        <li key={text}>
          <button type="button" onClick={remove} aria-label={tr(`Quitar el filtro: ${text}`, `Remove the filter: ${text}`)}>
            <span>{text}</span> <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
      <li>
        <button type="button" className="link" onClick={() => go({ n: -1, r: '', dr: '', xa: [], xc: [] })}>
          {chips.length > 0 ? tr('Quitar filtros', 'Clear filters') : tr('Volver a hoy', 'Back to today')}
        </button>
      </li>
    </ul>
  );
}

// ---------- Filas: nombre, importe y barra ----------

const MOVE: KeyframeAnimationOptions = { duration: 260, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' };

// Al cambiar el orden, cada fila va de su sitio al nuevo en vez de saltar (INT-24).
function useGlide(): RefObject<HTMLUListElement | null> {
  const box = useRef<HTMLUListElement>(null);
  const before = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const list = box.current!;
    const now = new Map<string, number>();
    for (const row of list.children as Iterable<HTMLElement>) {
      const id = row.dataset.id!;
      const top = row.offsetTop - list.offsetTop;
      const old = before.current.get(id);
      now.set(id, top);
      if (before.current.size === 0 || isCalm()) continue;
      if (old === undefined) row.animate([{ opacity: 0 }, { opacity: 1 }], MOVE);
      else if (old !== top) row.animate([{ transform: `translateY(${old - top}px)` }, { transform: 'none' }], MOVE);
    }
    before.current = now;
  });
  return box;
}

const Track = ({ amount, largest, color, diverging = false }: { amount: number; largest: number; color: string; diverging?: boolean }) => {
  const size = Math.min(100, (Math.abs(amount) / largest) * 100);
  const style = diverging
    ? { width: `${size / 2}%`, [amount < 0 ? 'right' : 'left']: '50%' }
    : { width: amount === 0 ? 0 : `max(3px, ${size}%)`, left: 0 };
  return (
    <span className={diverging ? 'track diverging' : 'track'} aria-hidden="true">
      <i style={{ ...style, background: color }} />
    </span>
  );
};

export interface RowItem {
  id: string;
  name: string;
  note?: ReactNode;
  // Título de apartado que va delante de esta fila.
  heading?: ReactNode;
  value: ReactNode;
  amount: number;
  color: string;
  // Lo que se abre en el panel al pulsarla.
  level?: Level;
  scope?: Period;
  // Qué cambia al entrar en ella con su flecha (INT-36).
  into?: Partial<View> | null;
}

// Se lee sin pasar el ratón y funciona igual al tocar. Con `off`, el cuadro de cada fila la quita o la devuelve (INT-1).
// `diverging` pone el cero en el centro, para subidas y bajadas. `inside` son los niveles ya abiertos en el panel.
export function Rows({ items, view, off, diverging = false, inside = [] }: {
  items: RowItem[];
  view: View;
  off?: string[];
  diverging?: boolean;
  inside?: Level[];
}) {
  const box = useGlide();
  const largest = Math.max(1, ...items.map((item) => Math.abs(item.amount)));
  return (
    <ul ref={box} className={`rows${off ? ' with-toggle' : ''}${items.some((item) => item.into) ? ' with-enter' : ''}`}>
      {items.map(({ id, name, note, heading, value, amount, color, level, scope, into }) => {
        const shown = !off?.includes(id);
        const content = (
          <>
            <span className="row-name">
              <span>{name}</span>
              {note && <small>{note}</small>}
            </span>
            <span className="amount">{value}</span>
            <Track amount={shown ? amount : 0} largest={largest} color={color} diverging={diverging} />
          </>
        );
        const levels = level && [...inside, level];
        return (
          <li key={id} data-id={id} className={shown ? undefined : 'off'}>
            {heading && <b className="heading">{heading}</b>}
            {off && (
              <button type="button" className="toggle" aria-pressed={shown} aria-label={`${shown ? tr('Quitar', 'Remove') : tr('Devolver', 'Bring back')} ${name}`} title={shown ? tr('Quitar', 'Remove') : tr('Devolver', 'Bring back')} onClick={() => go({ off: toggle(off, id) })}>
                <i style={{ borderColor: color, background: shown ? color : undefined }} />
              </button>
            )}
            {levels ? (
              <button type="button" className="row" aria-expanded={inside.length === 0 ? isOpen(view, levels, scope) : undefined} onClick={() => openDetail(levels, scope)}>
                {content}
              </button>
            ) : (
              <div className="row">{content}</div>
            )}
            {into && (
              <button type="button" className="round enter-row" aria-label={tr(`Entrar en ${name}`, `Go into ${name}`)} title={tr(`Entrar en ${name}`, `Go into ${name}`)} onClick={() => go(into)}>
                <Arrow />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// El nombre de un conjunto de filas y su total. Con `into`, el nombre entra en él (GAS-10).
export const SetHeading = ({ name, total, into }: { name: string; total: ReactNode; into?: Partial<View> | null }) => (
  <>
    {into ? (
      <button type="button" className="into" aria-label={tr(`Entrar en ${name}`, `Go into ${name}`)} onClick={() => go(into)}>
        <span>{name}</span> <Arrow />
      </button>
    ) : (
      <span>{name}</span>
    )}{' '}
    {total !== null && <span className="total">{total}</span>}
  </>
);

interface ClassRowOptions {
  off?: string[];
  // Lo que cuenta en el total, si las filas son solo una parte.
  all?: { id: string; amount: number }[];
  into?: (classId: string) => Partial<View> | null;
}

// Filas de grupos, repartidas por clase: cada una con su nombre y su total, de mayor a menor (AJU-2). Sin `format` no se enseña.
export function classRows(model: Model, items: RowItem[], format: ((amount: number) => ReactNode) | null, { off = [], all = items, into }: ClassRowOptions = {}): RowItem[] {
  return byClassAmount<{ id: string; amount: number }>(model, items, (item) => item.amount, all).flatMap((part) => {
    const total = sum(all.filter((item) => classIdOf(model, item.id) === part.id && !off.includes(item.id)).map((item) => item.amount));
    const heading = <SetHeading name={part.name} total={format && format(total)} into={into?.(part.id)} />;
    return (part.items as RowItem[]).map((item, index) => (index === 0 && part.name !== '' ? { ...item, heading } : item));
  });
}

// Va debajo de unas filas con cuadro: cuánto suma lo que queda y cómo devolver lo quitado.
export function HiddenNote({ amounts, off, money }: { amounts: { id: string; amount: number }[]; off: string[]; money: Money }) {
  const visible = amounts.filter((item) => !off.includes(item.id));
  const hidden = amounts.length - visible.length;
  if (hidden === 0) return null;
  return (
    <p className="hidden-note">
      <span>
        {tr('Quedan', 'Remaining:')} <b>{money.short(sum(visible.map((item) => item.amount)))}</b>
      </span>
      <button type="button" className="strong" onClick={() => go({ off: [] })}>
        {tr('Mostrar todo', 'Show all')} ({plural(hidden, tr('quitado', 'removed'), tr('quitados', 'removed'))})
      </button>
    </p>
  );
}

// Importe con su parte del total.
export const WithShare = ({ amount, amounts, money }: { amount: number; amounts: number[]; money: Money }) => {
  const share = shareOf(amount, amounts);
  return (
    <>
      {money.short(amount)} {share !== null && <small>{percent(share)}</small>}
    </>
  );
};

// ---------- Movimientos sueltos ----------

const MORE = 100;

// `first` son los que se ven sin pedir más.
export function Lines({ list, amount, first = 6, today }: { list: Line[]; amount: (line: Line) => ReactNode; first?: number; today: string }) {
  const [shown, setShown] = useState(first);
  const left = list.length - shown;
  return (
    <>
      <ul className="lines">
        {list.slice(0, shown).map((line, index) => (
          <li key={index}>
            <span className="muted">
              {shortDate(line.date)}
              {line.date.slice(0, 4) !== today.slice(0, 4) && <small>{line.date.slice(0, 4)}</small>}
            </span>
            <span>
              {line.payeeName}
              <small>{[line.isIncome ? '' : line.categoryName, line.memo].filter(Boolean).join(' · ')}</small>
            </span>
            <span className="amount">{amount(line)}</span>
          </li>
        ))}
      </ul>
      {left > 0 && (
        <button type="button" className="link more" onClick={() => setShown(shown + MORE)}>
          {left <= MORE ? tr(`Ver los ${list.length}`, `Show all ${list.length}`) : tr(`Ver ${MORE} más de los ${list.length.toLocaleString(LOCALE)}`, `Show ${MORE} more of ${list.length.toLocaleString(LOCALE)}`)}
        </button>
      )}
    </>
  );
}

// ---------- Lo abierto en el panel ----------

// Primer nivel abierto, que es lo que se resalta en la página, y sus fechas si son otras.
export function openLevel(view: View): { level: Level | null; scope: Period | null } {
  return { level: readLevels(view.det)[0] ?? null, scope: readPeriod(view.dr) };
}

// Columnas del gráfico que corresponden a lo abierto. Si son de otras fechas, no se resalta nada.
export function markOf(view: View, slots: Slot[], idOf: (level: Level) => string | null): Mark | null {
  const { level, scope } = openLevel(view);
  const id = level && idOf(level);
  if (id === null) return null;
  if (scope === null) return id === '' ? null : { id, slots: null };
  const inside = slots.flatMap((slot, index) => (slot.from >= scope.from && slot.to <= scope.to ? [index] : []));
  return inside.length === 0 ? null : { id, slots: inside };
}

// ---------- Gráfico o tabla (INT-9) ----------

export function ChartOrTable({ id, view, chart, head, rows, children }: {
  id: string;
  view: View;
  chart: ReactNode;
  head: ReactNode[];
  rows: ReactNode[][];
  children?: ReactNode;
}) {
  const asTable = view.t.includes(id);
  return (
    <div>
      <div className="chart-head">
        <div>{children}</div>
        <Segmented
          label={tr('Ver como', 'View as')}
          options={[{ value: 0, text: tr('Gráfico', 'Chart') }, { value: 1, text: tr('Tabla', 'Table') }]}
          value={asTable ? 1 : 0}
          onChange={(value) => go({ t: value === (asTable ? 1 : 0) ? view.t : toggle(view.t, id) })}
        />
      </div>
      {asTable ? <DataTable head={head} rows={rows} /> : chart}
    </div>
  );
}

function DataTable({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="table" tabIndex={0} role="region" aria-label={tr('Tabla de datos', 'Data table')}>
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
  );
}

// Aviso de que algún mes no está entero.
export const CutNote = ({ slots }: { slots: Slot[] }) => (slots.some((slot) => slot.cut) ? <> {tr('* Mes incompleto: solo cuentan los días elegidos.', '* Incomplete month: only the chosen days count.')}</> : null);

// El signo y la flecha dicen lo mismo que el color (CAL-5).
// Lo que se vería como «0 €» no ha cambiado.
export const isSame = (amount: number): boolean => Math.round(amount / 1000) === 0;

export function Change({ amount, money, good }: { amount: number; money: Money; good: boolean }) {
  if (isSame(amount)) return <span className="muted">= {money.short(0)}</span>;
  return (
    <span className={good ? 'good' : 'bad'}>
      <span aria-hidden="true">{amount > 0 ? '▲' : '▼'}</span> {money.short(Math.abs(amount))}
      <span className="sr-only">{amount > 0 ? tr(' más', ' more') : tr(' menos', ' less')}</span>
    </span>
  );
}

export function Card({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {note && <p className="muted">{note}</p>}
      {children}
    </section>
  );
}

// ---------- Ruta para volver a un nivel anterior (INT-3) ----------

export function Trail({ view, model }: { view: View; model: Model }) {
  if (view.l + view.g + view.c + view.p === '' && view.o === 0) return null;
  const back = { s: 'gastos', p: '', k: '', q: '', grp: '', by: '', o: 0, off: [] } as const;
  // Se ve la clase del grupo aunque no se haya entrado por ella.
  const klass = view.l || (view.g !== '' && !model.settings.aside.includes(view.g) && classesOf(model).length > 0 ? classIdOf(model, view.g) : '');
  const steps = [
    { name: tr('Todos los gastos', 'All spending'), href: linkTo(view, { ...back, l: '', g: '', c: '', by: outermost(view) }) },
    ...(klass !== '' ? [{ name: className(model, klass), href: linkTo(view, { ...back, l: klass, g: '', c: '', by: view.l !== '' && view.g !== '' ? outside(view) : '' }) }] : []),
    ...(view.g !== '' ? [{ name: nameOf(model, 'group', view.g), href: linkTo(view, { ...back, c: '', by: outside(view) }) }] : []),
    ...(view.c !== '' && view.c !== view.g ? [{ name: nameOf(model, 'category', view.c), href: linkTo(view, back) }] : []),
    ...(view.p !== '' ? [{ name: nameOf(model, 'payee', view.p), href: '' }] : []),
    ...(view.o > 0 && view.s === 'gastos' ? [{ name: tr('Otros', 'Other'), href: '' }] : []),
  ];
  return (
    <nav aria-label={tr('Nivel', 'Level')} className="trail">
      <ol>
        {steps.map((step, index) => (
          <li key={index}>{index === steps.length - 1 ? <b aria-current="page">{step.name}</b> : <a href={step.href}>{step.name}</a>}</li>
        ))}
      </ol>
    </nav>
  );
}

// ---------- Niveles del gasto ----------

export const BY_NAMES: Record<By, string> = { class: tr('Clases', 'Classes'), group: tr('Grupos', 'Groups'), category: tr('Categorías', 'Categories'), payee: tr('Beneficiarios', 'Payees') };
