// Piezas que comparten varias secciones.

import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import {
  NONE, OTHER, className, isGroupExcluded, moveSpan, nameOf, periodMonths, shareOf, sum, toggle, toggleCategory, toggleGroup, zoomSpan,
} from './calc.ts';
import type { By, Flow, Model, Path } from './calc.ts';
import { longMonth, percent, shortMonth } from './format.ts';
import type { Money } from './format.ts';
import type { Zoom } from './gestures.ts';
import { LENGTHS } from './state.ts';
import type { View } from './state.ts';
import { go, linkTo } from './useView.ts';

export interface Context {
  model: Model;
  view: View;
  money: Money;
  // Último mes que se está viendo.
  month: string;
}

export interface SectionProps extends Context {
  // Ya filtrados por cuenta y categoría.
  flows: Flow[];
  months: string[];
}

export const pathOf = (view: View): Path => ({ klass: view.l, group: view.g, category: view.c, payee: view.p });

export const plural = (count: number, one: string, many: string): string =>
  `${count.toLocaleString('es-ES')} ${count === 1 ? one : many}`;

// Lo que no tiene categoría es a la vez grupo y categoría: se salta un nivel que no aporta nada.
export const groupPath = (id: string): Partial<View> => ({ g: id, c: id === NONE ? NONE : '' });

export const PERIOD_NAMES: Record<number, string> = { 1: 'Mes', 6: '6 m', 12: '12 m', 24: '24 m', 0: 'Todo' };
const PERIOD_LABELS: Record<number, string> = { 1: 'Un mes', 6: '6 meses', 12: '12 meses', 24: '24 meses', 0: 'Todo el histórico' };

// Vistas de un solo mes, vistas por meses y vistas que suman un periodo.
const oneMonth = (view: View): boolean => view.s === 'resumen' || (view.s === 'gastos' && ['comp', 'cal', 'plan'].includes(view.tab));
export const isMonthly = (view: View): boolean =>
  view.s === 'flujo' || view.s === 'patrimonio' || (view.s === 'gastos' && view.tab === 'evo');

// Los gráficos por meses necesitan varios: con «Mes» enseñan los 12 que acaban en él.
export const lengthOf = (view: View): number => (oneMonth(view) ? 1 : view.n === 1 && isMonthly(view) ? 12 : view.n);

// Movimientos conserva el tramo del gráfico desde el que se ha llegado.
export const zoomOf = (view: View): string => (isMonthly(view) || view.s === 'movimientos' ? view.z : '');

export const rangeText = (months: string[]): string =>
  months.length === 1 ? longMonth(months[0]!) : `${shortMonth(months[0]!)} a ${shortMonth(months.at(-1)!)}`;

export function Segmented<T extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; text: string; label?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-label={option.label} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.text}
        </button>
      ))}
    </div>
  );
}

export function Select<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; text: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <label className="select">
      <span className="muted">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.text}
          </option>
        ))}
      </select>
    </label>
  );
}

// ---------- Filtros globales ----------

export function FilterBar({ context, months }: { context: Context; months: string[] }) {
  const { model, view, month } = context;
  const zoom = zoomOf(view);
  const position = model.months.indexOf(month);
  const first = model.months.indexOf(months[0]!);
  const step = (change: number) => {
    // Con zoom se mueve el tramo entero.
    if (zoom !== '') {
      const span = moveSpan({ from: first, to: position }, model.months.length, change);
      go({ z: spanText(model, span.from, span.to) });
      return;
    }
    const next = model.months[position + change]!;
    go({ m: next === model.current ? '' : next, d: 0 });
  };
  const lengths = isMonthly(view) ? LENGTHS.filter((length) => length !== 1) : LENGTHS;

  return (
    <div className="filters">
      <div className="stepper">
        <button type="button" aria-label="Mes anterior" disabled={(zoom === '' ? position : first) <= 0} onClick={() => step(-1)}>
          <Arrow back />
        </button>
        <span aria-live="polite">{rangeText(months)}</span>
        <button type="button" aria-label="Mes siguiente" disabled={month === model.current} onClick={() => step(1)}>
          <Arrow />
        </button>
      </div>
      {!oneMonth(view) && (
        <Segmented
          label="Periodo"
          options={lengths.map((value) => ({ value, text: PERIOD_NAMES[value]!, label: PERIOD_LABELS[value]! }))}
          value={zoom === '' ? lengthOf(view) : -1}
          onChange={(n) => go({ n, z: '' })}
        />
      )}
      <Menu title="Cuentas">
        {model.accounts
          .filter((account) => Object.keys(account.changes).length > 0)
          .map((account) => (
            <Check key={account.id} checked={!view.xa.includes(account.id)} onChange={() => go({ xa: toggle(view.xa, account.id) })}>
              {account.name}
            </Check>
          ))}
      </Menu>
      <CategoryMenu model={model} excluded={view.xc} />
      <ActiveFilters context={context} />
    </div>
  );
}

function CategoryMenu({ model, excluded }: { model: Model; excluded: string[] }) {
  const [open, setOpen] = useState<string[]>([]);
  return (
    <Menu title="Categorías">
      {model.groups.map((group) => {
        const own = model.categories.filter((category) => category.groupId === group.id);
        const out = isGroupExcluded(excluded, group.id, model.categories);
        const isOut = (id: string) => out || excluded.includes(id);
        const expanded = open.includes(group.id);
        return (
          <div key={group.id}>
            <div className="menu-row">
              <Check
                checked={!out}
                partial={!out && own.some((category) => isOut(category.id))}
                onChange={() => go({ xc: toggleGroup(excluded, group.id, model.categories) })}
              >
                <b title={group.name}>{group.short}</b>
              </Check>
              {own.length > 1 && (
                <button type="button" aria-label={`Categorías de ${group.short}`} aria-expanded={expanded} onClick={() => setOpen(toggle(open, group.id))}>
                  <Arrow turned={expanded} />
                </button>
              )}
            </div>
            {expanded && (
              <div className="menu-inner">
                {own.map((category) => (
                  <Check key={category.id} checked={!isOut(category.id)} onChange={() => go({ xc: toggleCategory(excluded, category, model.categories) })}>
                    {category.name}
                  </Check>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </Menu>
  );
}

const MAX_CHIPS = 3;

function ActiveFilters({ context: { model, view } }: { context: Context }) {
  const named = (ids: string[], items: { id: string; name: string; short?: string }[]) =>
    ids.flatMap((id) => {
      const item = items.find((candidate) => candidate.id === id);
      return item ? [{ id, name: item.short ?? item.name }] : [];
    });
  const chips = (key: 'xa' | 'xc', noun: string, items: { id: string; name: string }[]) =>
    items.length > MAX_CHIPS
      ? [{ id: key, name: `${items.length} ${noun}`, remove: () => go({ [key]: [] }) }]
      : items.map((item) => ({ ...item, remove: () => go({ [key]: view[key].filter((id) => id !== item.id) }) }));

  const all = [
    ...chips('xa', 'cuentas', named(view.xa, model.accounts)),
    ...chips('xc', 'categorías o grupos', named(view.xc, [...model.groups, ...model.categories.filter((item) => item.id !== item.groupId)])),
  ];
  if (all.length === 0 && view.m === '') return null;
  return (
    <ul className="chips" aria-label="Filtros activos">
      {all.map((chip) => (
        <li key={chip.id}>
          <button type="button" onClick={chip.remove} aria-label={`Quitar el filtro: sin ${chip.name}`}>
            Sin {chip.name} <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
      <li>
        <button type="button" className="link" onClick={() => go({ m: '', z: '', d: 0, xa: [], xc: [] })}>
          {all.length > 0 ? 'Quitar filtros' : 'Volver al mes actual'}
        </button>
      </li>
    </ul>
  );
}

function Menu({ title, children }: { title: string; children: ReactNode }) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (event: Event) => {
      if (!box.current!.contains(event.target as Node)) box.current!.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !box.current!.open) return;
      box.current!.open = false;
      box.current!.querySelector('summary')!.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  return (
    <details className="menu" ref={box}>
      <summary>{title}</summary>
      <div className="menu-panel">{children}</div>
    </details>
  );
}

export function Check({ checked, partial = false, onChange, children }: { checked: boolean; partial?: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        ref={(input) => {
          if (input) input.indeterminate = partial;
        }}
        onChange={onChange}
      />
      <span>{children}</span>
    </label>
  );
}

export const Arrow = ({ back = false, turned = false }: { back?: boolean; turned?: boolean }) => (
  <svg viewBox="0 0 24 24" className="arrow" aria-hidden="true" style={{ rotate: back ? '180deg' : turned ? '90deg' : undefined }}>
    <path d="M9 5l7 7-7 7" />
  </svg>
);

// ---------- Leyenda que quita, devuelve y deja solo (INT-1, INT-2) ----------

export interface LegendItem {
  id: string;
  name: string;
  detail?: string;
  // Título de apartado que va delante de este elemento.
  heading?: string;
  color: string;
  amount: number;
  // Adónde lleva la flecha, si se puede profundizar.
  href?: string;
  hrefLabel?: string;
}

// Con `bars`, cada elemento lleva una barra con su tamaño, útil si no hay otro gráfico que lo enseñe.
export function Legend({ items, off, money, bars = false }: { items: LegendItem[]; off: string[]; money: Money; bars?: boolean }) {
  const largest = Math.max(1, ...items.map((item) => Math.abs(item.amount)));
  const visible = items.filter((item) => !off.includes(item.id));
  const amounts = visible.map((item) => item.amount);
  const total = sum(amounts);
  const hidden = items.length - visible.length;
  return (
    <div>
      <ul className="legend">
        {items.map((item) => {
          const shown = !off.includes(item.id);
          const share = shown ? shareOf(item.amount, amounts) : null;
          return (
            <Fragment key={item.id}>
              {item.heading && <li className="heading">{item.heading}</li>}
              <li>
                <button type="button" className="legend-toggle" aria-pressed={shown} onClick={() => go({ off: toggle(off, item.id) })}>
                  <i style={{ borderColor: item.color, background: shown ? item.color : undefined }} />
                  <span>
                    <span className="legend-name">{item.name}</span>
                    {item.detail && <small>{item.detail}</small>}
                  </span>
                  <span className="amount">{money.short(item.amount)}</span>
                  <small className="amount">{share !== null && percent(share)}</small>
                  {bars && <Track amount={shown ? item.amount : 0} largest={largest} color={item.amount < 0 ? 'var(--bad)' : item.color} />}
                </button>
                {items.length > 1 && (
                  <button
                    type="button"
                    className="legend-only"
                    aria-label={`Ver solo ${item.name}`}
                    onClick={() => go({ off: items.filter((other) => other.id !== item.id).map((other) => other.id) })}
                  >
                    Solo
                  </button>
                )}
                {item.href && (
                  <a href={item.href} aria-label={item.hrefLabel}>
                    <Arrow />
                  </a>
                )}
              </li>
            </Fragment>
          );
        })}
      </ul>
      <p className="legend-total">
        <span>{hidden > 0 ? 'Total visible' : 'Total'}</span>
        <span className="amount">{money.short(total)}</span>
      </p>
      {hidden > 0 ? (
        <button type="button" className="strong" onClick={() => go({ off: [] })}>
          Mostrar todo ({hidden} {hidden === 1 ? 'oculto' : 'ocultos'})
        </button>
      ) : (
        items.length > 1 && <p className="muted">Pulsa un nombre para quitarlo o devolverlo.</p>
      )}
    </div>
  );
}

// ---------- Zoom (INT-13) ----------

const spanText = (model: Model, from: number, to: number): string => `${model.months[from]}.${model.months[to]}`;

// En los gráficos por meses, el zoom cambia los meses que se ven: total, leyenda y tabla cambian con él.
export function monthZoom({ model, view }: Context, months: string[]): Zoom {
  const span = { from: model.months.indexOf(months[0]!), to: model.months.indexOf(months.at(-1)!) };
  return {
    size: model.months.length,
    span,
    min: 2,
    focus: span.to,
    zoomed: view.z !== '',
    onChange: ({ from, to }, gesture) => {
      const end = model.months.includes(view.m) ? view.m : model.current;
      const chosen = periodMonths(model, end, lengthOf(view));
      const same = model.months[from] === chosen[0] && model.months[to] === chosen.at(-1);
      go({ z: same ? '' : spanText(model, from, to) }, gesture && view.z !== '');
    },
    onReset: () => go({ z: '' }),
  };
}

function ZoomButtons({ zoom }: { zoom: Zoom }) {
  const { size, span, min, focus } = zoom;
  const length = span.to - span.from + 1;
  const anchor = Math.max(0, Math.min(1, (focus - span.from + 0.5) / length));
  const change = (direction: 'in' | 'out') => zoom.onChange(zoomSpan(span, size, direction, anchor, min), false);
  return (
    <>
      {zoom.zoomed && (
        <button type="button" className="link" onClick={zoom.onReset}>
          Quitar zoom
        </button>
      )}
      <div className="segmented" role="group" aria-label="Zoom">
        <button type="button" className="square" aria-label="Alejar" title="Alejar" disabled={length >= size} onClick={() => change('out')}>
          −
        </button>
        <button type="button" className="square" aria-label="Acercar" title="Acercar" disabled={length <= min} onClick={() => change('in')}>
          +
        </button>
      </div>
    </>
  );
}

// ---------- Gráfico o tabla (INT-9) ----------

export function ChartOrTable({ id, view, zoom, chart, head, rows, children }: {
  id: string;
  view: View;
  zoom?: Zoom;
  chart: ReactNode;
  head: string[];
  rows: ReactNode[][];
  children?: ReactNode;
}) {
  const asTable = view.t.includes(id);
  return (
    <div>
      <div className="chart-head">
        <div>{children}</div>
        <div className="chart-tools">
          {zoom && !asTable && <ZoomButtons zoom={zoom} />}
          <Segmented
            label="Ver como"
            options={[{ value: 0, text: 'Gráfico' }, { value: 1, text: 'Tabla' }]}
            value={asTable ? 1 : 0}
            onChange={(value) => go({ t: value === (asTable ? 1 : 0) ? view.t : toggle(view.t, id) })}
          />
        </div>
      </div>
      {asTable ? <DataTable head={head} rows={rows} /> : chart}
    </div>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="table" tabIndex={0} role="region" aria-label="Tabla de datos">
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

// ---------- Barras ----------

export interface BarItem {
  id: string;
  name: string;
  note?: ReactNode;
  value: ReactNode;
  amount: number;
  color: string;
  href?: string;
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

// Lista de barras con su nombre e importe: se lee sin pasar el ratón y funciona igual al tocar.
// `diverging` pone el cero en el centro, para subidas y bajadas.
export function Bars({ items, diverging = false }: { items: BarItem[]; diverging?: boolean }) {
  const largest = Math.max(1, ...items.map((item) => Math.abs(item.amount)));
  return (
    <ul className="bars">
      {items.map((item) => {
        const content = (
          <>
            <span className="bar-name">
              {item.name}
              {item.note && <small>{item.note}</small>}
            </span>
            <span className="amount">{item.value}</span>
            <Track amount={item.amount} largest={largest} color={item.color} diverging={diverging} />
          </>
        );
        return <li key={item.id}>{item.href ? <a href={item.href}>{content}</a> : <div>{content}</div>}</li>;
      })}
    </ul>
  );
}

// El signo y la flecha dicen lo mismo que el color (CAL-5).
export function Change({ amount, money, good }: { amount: number; money: Money; good: boolean }) {
  return (
    <span className={good ? 'good' : 'bad'}>
      <span aria-hidden="true">{amount > 0 ? '▲' : amount < 0 ? '▼' : '='}</span> {money.short(Math.abs(amount))}
      <span className="sr-only">{amount > 0 ? ' más' : amount < 0 ? ' menos' : ''}</span>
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
  const back = { s: 'gastos', p: '', k: '', q: '', grp: '', by: '', o: 0, off: [] } as const;
  const steps = [
    { name: 'Todos los gastos', href: linkTo(view, { ...back, l: '', g: '', c: '' }) },
    ...(view.l !== '' ? [{ name: className(model, view.l), href: linkTo(view, { ...back, g: '', c: '' }) }] : []),
    ...(view.g !== '' ? [{ name: nameOf(model, 'group', view.g), href: linkTo(view, { ...back, c: '' }) }] : []),
    ...(view.c !== '' && view.c !== view.g ? [{ name: nameOf(model, 'category', view.c), href: linkTo(view, back) }] : []),
    ...(view.p !== '' ? [{ name: nameOf(model, 'payee', view.p), href: '' }] : []),
    ...(view.o > 0 && view.s === 'gastos' ? [{ name: 'Otros', href: '' }] : []),
  ];
  return (
    <nav aria-label="Nivel" className="trail">
      <ol>
        {steps.map((step, index) => (
          <li key={index}>{index === steps.length - 1 ? <b aria-current="page">{step.name}</b> : <a href={step.href}>{step.name}</a>}</li>
        ))}
      </ol>
    </nav>
  );
}

// ---------- Niveles del gasto ----------

export const BY_NAMES: Record<By, string> = { class: 'Clases', group: 'Grupos', category: 'Categorías', payee: 'Beneficiarios' };

// A qué vista lleva un elemento de un desglose.
export function enter(view: View, model: Model, by: By, id: string): Partial<View> {
  const reset = { by: '', o: 0, off: [] } as const;
  if (id === OTHER) return { o: view.o + 1, by: view.by, off: [] };
  if (by === 'class') return { ...reset, l: id };
  if (by === 'group') return { ...reset, ...groupPath(id) };
  if (by === 'category') return { ...reset, g: model.categories.find((item) => item.id === id)?.groupId ?? '', c: id };
  return { ...reset, s: 'movimientos', p: id, n: lengthOf(view) };
}
