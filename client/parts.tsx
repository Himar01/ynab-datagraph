// Piezas que comparten varias secciones.

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { isGroupExcluded, moveSpan, periodMonths, shareOf, sum, toggle, toggleCategory, toggleGroup, zoomSpan } from './calc.ts';
import type { Model } from './calc.ts';
import { longMonth, percent, shortMonth } from './format.ts';
import type { Money } from './format.ts';
import type { Zoom } from './gestures.ts';
import { LENGTHS } from './state.ts';
import type { View } from './state.ts';
import { go } from './useView.ts';

export interface Context {
  model: Model;
  view: View;
  money: Money;
  // Último mes que se está viendo.
  month: string;
}

export const PERIOD_NAMES: Record<number, string> = { 1: 'Mes', 6: '6 m', 12: '12 m', 24: '24 m', 0: 'Todo' };
const PERIOD_LABELS: Record<number, string> = { 1: 'Un mes', 6: '6 meses', 12: '12 meses', 24: '24 meses', 0: 'Todo el histórico' };

// Los gráficos por meses necesitan varios: con «Mes» enseñan los 12 que acaban en él.
export const lengthOf = (view: View): number =>
  view.s === 'resumen' ? 1 : view.n === 1 && view.s !== 'movimientos' ? 12 : view.n;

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

// ---------- Filtros globales ----------

export function FilterBar({ context, months }: { context: Context; months: string[] }) {
  const { model, view, month } = context;
  const position = model.months.indexOf(month);
  const first = model.months.indexOf(months[0]!);
  const step = (change: number) => {
    // Con zoom se mueve el tramo entero.
    if (view.z !== '') {
      const span = moveSpan({ from: first, to: position }, model.months.length, change);
      go({ z: spanText(model, span.from, span.to) });
      return;
    }
    const next = model.months[position + change]!;
    go({ m: next === model.current ? '' : next });
  };
  const lengths = view.s === 'movimientos' ? LENGTHS : LENGTHS.filter((length) => length !== 1);

  return (
    <div className="filters">
      <div className="stepper">
        <button type="button" aria-label="Mes anterior" disabled={(view.z === '' ? position : first) <= 0} onClick={() => step(-1)}>
          <Arrow back />
        </button>
        <span aria-live="polite">{rangeText(months)}</span>
        <button type="button" aria-label="Mes siguiente" disabled={month === model.current} onClick={() => step(1)}>
          <Arrow />
        </button>
      </div>
      {view.s !== 'resumen' && (
        <Segmented
          label="Periodo"
          options={lengths.map((value) => ({ value, text: PERIOD_NAMES[value]!, label: PERIOD_LABELS[value]! }))}
          value={view.z === '' ? lengthOf(view) : -1}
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
        <button type="button" className="link" onClick={() => go({ m: '', z: '', xa: [], xc: [] })}>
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

function Check({ checked, partial = false, onChange, children }: { checked: boolean; partial?: boolean; onChange: () => void; children: ReactNode }) {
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
  color: string;
  amount: number;
  // Adónde lleva la flecha, si se puede profundizar.
  href?: string;
  hrefLabel?: string;
}

export function Legend({ items, off, money }: { items: LegendItem[]; off: string[]; money: Money }) {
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
            <li key={item.id}>
              <button type="button" className="legend-toggle" aria-pressed={shown} onClick={() => go({ off: toggle(off, item.id) })}>
                <i style={{ borderColor: item.color, background: shown ? item.color : undefined }} />
                <span>
                  <span className="legend-name">{item.name}</span>
                  {item.detail && <small>{item.detail}</small>}
                </span>
                <span className="amount">{money.short(item.amount)}</span>
                <small className="amount">{share !== null && percent(share)}</small>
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
  zoom: Zoom;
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
          <ZoomButtons zoom={zoom} />
          <Segmented
            label="Ver como"
            options={[{ value: 0, text: 'Gráfico' }, { value: 1, text: 'Tabla' }]}
            value={asTable ? 1 : 0}
            onChange={(value) => go({ t: value === (asTable ? 1 : 0) ? view.t : toggle(view.t, id) })}
          />
        </div>
      </div>
      {asTable ? (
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
      ) : (
        chart
      )}
    </div>
  );
}
