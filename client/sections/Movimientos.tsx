import { useEffect, useMemo, useState } from 'react';

import { LOCALE, tr } from '../../server/language.ts';

import { categoryOf, groupFlows, movements, nameOf, searchFlows, signed, sortFlows, sum, toggle } from '../calc.ts';
import type { Flow, GroupBy, Line, Order } from '../calc.ts';
import { longMonth, ofPeriod, plural, shortDate } from '../format.ts';
import type { Money } from '../format.ts';
import { Trail, pathOf } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { monthsIn } from '../period.ts';
import { Arrow, Segmented, Select } from '../pieces.tsx';
import type { View } from '../state.ts';
import { go, linkTo } from '../useView.ts';

const PAGE = 100;
// Safari solo admite 100 cambios de dirección cada 30 segundos: al escribir se espera a una pausa.
const TYPING_PAUSE = 400;

const COLUMNS: Record<Order, string> = { date: tr('Fecha', 'Date'), payee: tr('Beneficiario', 'Payee'), category: tr('Categoría', 'Category'), account: tr('Cuenta', 'Account'), amount: tr('Importe', 'Amount') };

const ORDER_NAMES: [Exclude<View['ord'], ''>, string][] = [
  ['-date', tr('Más recientes', 'Newest')], ['date', tr('Más antiguos', 'Oldest')], ['amount', tr('Mayor gasto', 'Largest expense')], ['-amount', tr('Mayor ingreso', 'Largest income')],
  ['payee', tr('Beneficiario', 'Payee')], ['category', tr('Categoría', 'Category')], ['account', tr('Cuenta', 'Account')],
];

// Detalle al que se llega desde los gráficos. De entrada, primero lo que más dinero mueve (CAL-10).
export function Movimientos({ model, view, money, inside, period }: SectionProps) {
  const path = useMemo(() => pathOf(view), [view.l, view.g, view.c, view.p]);
  const fromIncome = view.k === 'in' && view.p !== '';
  const inPath = view.l + view.g + view.c + view.p !== '' && !fromIncome;
  const [query, setQuery] = useSearch(view.q);
  const { list } = useMemo(() => movements(inside, path, view.k), [inside, path, view.k]);
  const found = useMemo(() => searchFlows(list, query), [list, query]);
  const chosen = view.ord || (view.k === 'in' ? '-amount' : 'amount');
  const sorted = useSorted(found, chosen);
  const groups = useMemo(() => (view.grp === '' ? null : groupFlows(sorted, view.grp)), [sorted, view.grp]);

  return (
    <>
      <h1>{tr('Movimientos', 'Transactions')}</h1>
      <div className="section-head">
        {inPath ? (
          <Trail view={view} model={model} />
        ) : fromIncome ? (
          <p>
            {tr('Ingresos de', 'Income from')} <b>{nameOf(model, 'payee', view.p)}</b>. <a href={linkTo(view, { p: '' })}>{tr('Ver todos los ingresos', 'See all income')}</a>
          </p>
        ) : (
          <Segmented
            label={tr('Tipo', 'Type')}
            options={[{ value: '', text: tr('Todos', 'All') }, { value: 'out', text: tr('Gastos', 'Spending') }, { value: 'in', text: tr('Ingresos', 'Income') }]}
            value={view.k}
            onChange={(k) => go({ k })}
          />
        )}
      </div>
      <div className="finder">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={tr('Buscar beneficiario, categoría, cuenta o nota', 'Search payee, category, account or memo')}
          aria-label={tr('Buscar en los movimientos', 'Search the transactions')}
          maxLength={100}
        />
        <Select
          label={tr('Agrupar por', 'Group by')}
          value={view.grp}
          options={[
            { value: '', text: tr('Sin agrupar', 'No grouping') }, { value: 'month', text: tr('Mes', 'Month') }, { value: 'category', text: tr('Categoría', 'Category') },
            { value: 'payee', text: tr('Beneficiario', 'Payee') }, { value: 'account', text: tr('Cuenta', 'Account') },
          ]}
          onChange={(grp: GroupBy) => go({ grp })}
        />
        <OrderSelect order={chosen} />
      </div>
      <p className="lead-small" role="status">
        <b>{plural(found.length, tr('movimiento', 'transaction'), tr('movimientos', 'transactions'))}</b>
        {found.length > 0 && (
          <>
            {' '}
            {tr(found.length === 1 ? 'que suma' : 'que suman', 'adding up to')} <b>{money.full(sum(found.map(signed)))}</b>
          </>
        )}{' '}
        <span className="muted">{ofPeriod(period)}</span>
      </p>
      {found.length > 0 &&
        (groups ? (
          <Groups key={view.grp} groups={groups} view={view} order={chosen} money={money} />
        ) : (
          <MovementTable list={sorted} money={money} order={chosen} years={monthsIn(period).length > 12} />
        ))}
    </>
  );
}

type Sorting = Exclude<View['ord'], ''>;

export function useSorted<T extends Line>(list: T[], order: Sorting): T[] {
  return useMemo(() => sortFlows(list, order.replace('-', '') as Order, order.startsWith('-')), [list, order]);
}

export function OrderSelect({ order }: { order: Sorting }) {
  const names: [Sorting, string][] = ORDER_NAMES.some(([value]) => value === order)
    ? ORDER_NAMES
    : [...ORDER_NAMES, [order, `${COLUMNS[order.replace('-', '') as Order]}, ${tr('al revés', 'reversed')}`]];
  return <Select label={tr('Ordenar por', 'Sort by')} value={order} options={names.map(([value, text]) => ({ value, text }))} onChange={(ord) => go({ ord })} />;
}

// Lo escrito filtra al momento; a la dirección de la página llega tras una pausa.
export function useSearch(saved: string): [string, (query: string) => void] {
  const [query, setQuery] = useState(saved);
  useEffect(() => setQuery(saved), [saved]);
  useEffect(() => {
    if (query === saved) return;
    const timer = setTimeout(() => go({ q: query }, true), TYPING_PAUSE);
    return () => clearTimeout(timer);
  }, [query]);
  return [query, setQuery];
}

function Groups({ groups, view, order, money }: { groups: ReturnType<typeof groupFlows>; view: View; order: Sorting; money: Money }) {
  const [open, setOpen] = useState<string[]>([]);
  return (
    <ul className="groups">
      {groups.map((group) => {
        const expanded = open.includes(group.id);
        return (
          <li key={group.id}>
            <button type="button" aria-expanded={expanded} onClick={() => setOpen(toggle(open, group.id))}>
              <Arrow turned={expanded} />
              <span>
                {view.grp === 'month' ? longMonth(group.name) : group.name} <small>{group.list.length.toLocaleString(LOCALE)}</small>
              </span>
              <Amount value={group.total} money={money} />
            </button>
            {expanded && <MovementTable list={group.list} money={money} order={order} years={view.grp !== 'month'} />}
          </li>
        );
      })}
    </ul>
  );
}

export const Amount = ({ value, money }: { value: number; money: Money }) => (
  <span className={value > 0 ? 'amount good' : 'amount'}>
    {value > 0 && '+'}
    {money.full(value)}
  </span>
);

// Con `order`, los títulos ordenan. `without` quita las columnas que en esa lista serían siempre iguales.
export function MovementTable({ list, money, order, years = false, without = [] }: {
  list: Line[];
  money: Money;
  order?: Sorting;
  years?: boolean;
  without?: Order[];
}) {
  const [shown, setShown] = useState(PAGE);
  const columns = (Object.keys(COLUMNS) as Order[]).filter((column) => !without.includes(column));
  const cells: Record<Order, (flow: Line) => React.ReactNode> = {
    date: (flow) => <>{shortDate(flow.date)}{years && ` ${flow.date.slice(0, 4)}`}</>,
    payee: (flow) => <>{flow.payeeName}{flow.memo && <small>{flow.memo}</small>}</>,
    category: categoryOf,
    account: (flow) => flow.accountName,
    amount: (flow) => <Amount value={signed(flow)} money={money} />,
  };
  return (
    <>
      <table className="movements">
        <thead>
          <tr>
            {columns.map((column) => {
              const active = order?.replace('-', '') === column;
              const down = active && order!.startsWith('-');
              return (
                <th key={column} scope="col" className={column} aria-sort={active ? (down ? 'descending' : 'ascending') : undefined}>
                  {order ? (
                    <button type="button" onClick={() => go({ ord: active && !down ? `-${column}` : active || column !== 'date' ? column : '-date' })}>
                      {COLUMNS[column]} <span aria-hidden="true">{active ? (down ? '↓' : '↑') : ''}</span>
                    </button>
                  ) : (
                    COLUMNS[column]
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {list.slice(0, shown).map((flow, index) => (
            <tr key={index}>
              {columns.map((column) => <td key={column} className={column}>{cells[column](flow)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {list.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)}>
          {tr('Ver más', 'Show more')} ({(list.length - shown).toLocaleString(LOCALE)} {tr('restantes', 'left')})
        </button>
      )}
    </>
  );
}
