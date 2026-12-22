// Piezas que comparten varias secciones.

import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { NONE, OTHER, className, isGroupExcluded, nameOf, shareOf, sum, toggle, toggleCategory, toggleGroup } from './calc.ts';
import type { By, Flow, Model, Path } from './calc.ts';
import { DateFilter } from './DatePicker.tsx';
import { percent } from './format.ts';
import type { Money } from './format.ts';
import type { Period, Slot } from './period.ts';
import { Arrow, Segmented } from './pieces.tsx';
import { lengthOf, samePeriodAs, withPeriod } from './state.ts';
import type { View } from './state.ts';
import { go, linkTo } from './useView.ts';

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

// Lo que no tiene categoría es a la vez grupo y categoría: se salta un nivel que no aporta nada.
export const groupPath = (id: string): Partial<View> => ({ g: id, c: id === NONE ? NONE : '' });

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

// Con `datesOnly` no se ofrecen cuentas ni categorías.
export function FilterBar({ context, datesOnly = false }: { context: Context; datesOnly?: boolean }) {
  const { model, view, period } = context;
  return (
    <div className="filters">
      <DateFilter
        period={period}
        span={model.span}
        today={model.today}
        length={view.r === '' ? lengthOf(view) : -1}
        onLength={(n) => go({ n, r: '', d: 0 })}
        onChange={(next) => go({ ...withPeriod(next, model.span), d: 0 })}
      />
      {!datesOnly && (
        <>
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
        </>
      )}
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
  if (all.length === 0 && view.r === '') return null;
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
        <button type="button" className="link" onClick={() => go({ n: -1, r: '', d: 0, xa: [], xc: [] })}>
          {all.length > 0 ? 'Quitar filtros' : 'Volver a hoy'}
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

// ---------- Gráfico o tabla (INT-9) ----------

export function ChartOrTable({ id, view, chart, head, rows, children }: {
  id: string;
  view: View;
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
        <Segmented
          label="Ver como"
          options={[{ value: 0, text: 'Gráfico' }, { value: 1, text: 'Tabla' }]}
          value={asTable ? 1 : 0}
          onChange={(value) => go({ t: value === (asTable ? 1 : 0) ? view.t : toggle(view.t, id) })}
        />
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

// Aviso de que algún mes no está entero.
export const CutNote = ({ slots }: { slots: Slot[] }) => (slots.some((slot) => slot.cut) ? <> * Mes incompleto: solo cuentan los días elegidos.</> : null);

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
  return { ...reset, ...samePeriodAs(view), s: 'movimientos', p: id };
}
