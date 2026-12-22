import { useEffect, useMemo, useState } from 'react';

import { categoryOf, groupFlows, movements, nameOf, searchFlows, signed, sortFlows, sum, toggle } from '../calc.ts';
import type { Flow, GroupBy, Order } from '../calc.ts';
import { longMonth, shortDate } from '../format.ts';
import type { Money } from '../format.ts';
import { Arrow, Segmented, Select, Trail, pathOf, plural, rangeText } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import type { View } from '../state.ts';
import { go, linkTo } from '../useView.ts';

const PAGE = 100;
// Safari solo admite 100 cambios de dirección cada 30 segundos: al escribir se espera a una pausa.
const TYPING_PAUSE = 400;

const COLUMNS: Record<Order, string> = { date: 'Fecha', payee: 'Beneficiario', category: 'Categoría', account: 'Cuenta', amount: 'Importe' };

const ORDER_NAMES: [View['ord'], string][] = [
  ['-date', 'Más recientes'], ['date', 'Más antiguos'], ['amount', 'Mayor gasto'], ['-amount', 'Mayor ingreso'],
  ['payee', 'Beneficiario'], ['category', 'Categoría'], ['account', 'Cuenta'],
];

export function Movimientos({ model, view, money, flows, months }: SectionProps) {
  const path = useMemo(() => pathOf(view), [view.l, view.g, view.c, view.p]);
  const fromIncome = view.k === 'in' && view.p !== '';
  const inPath = view.l + view.g + view.c + view.p !== '' && !fromIncome;
  const [query, setQuery] = useSearch(view.q);
  const { list } = useMemo(() => movements(flows, path, view.k, months), [flows, path, view.k, months]);
  const found = useMemo(() => searchFlows(list, query), [list, query]);
  const [order, down] = [view.ord.replace('-', '') as Order, view.ord.startsWith('-')];
  const sorted = useMemo(() => sortFlows(found, order, down), [found, order, down]);
  const groups = useMemo(() => (view.grp === '' ? null : groupFlows(sorted, view.grp)), [sorted, view.grp]);

  return (
    <>
      <h1>Movimientos</h1>
      <div className="section-head">
        {inPath ? (
          <Trail view={view} model={model} />
        ) : fromIncome ? (
          <p>
            Ingresos de <b>{nameOf(model, 'payee', view.p)}</b>. <a href={linkTo(view, { p: '' })}>Ver todos los ingresos</a>
          </p>
        ) : (
          <Segmented
            label="Tipo"
            options={[{ value: '', text: 'Todos' }, { value: 'out', text: 'Gastos' }, { value: 'in', text: 'Ingresos' }]}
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
          placeholder="Buscar beneficiario, categoría, cuenta o nota"
          aria-label="Buscar en los movimientos"
          maxLength={100}
        />
        <Select
          label="Agrupar por"
          value={view.grp}
          options={[
            { value: '', text: 'Sin agrupar' }, { value: 'month', text: 'Mes' }, { value: 'category', text: 'Categoría' },
            { value: 'payee', text: 'Beneficiario' }, { value: 'account', text: 'Cuenta' },
          ]}
          onChange={(grp: GroupBy) => go({ grp })}
        />
        <Select
          label="Ordenar por"
          value={view.ord}
          options={ORDER_NAMES.some(([value]) => value === view.ord)
            ? ORDER_NAMES.map(([value, text]) => ({ value, text }))
            : [...ORDER_NAMES, [view.ord, `${COLUMNS[order]}, al revés`] as const].map(([value, text]) => ({ value, text }))}
          onChange={(ord) => go({ ord })}
        />
      </div>
      <p className="lead-small" role="status">
        <b>{plural(found.length, 'movimiento', 'movimientos')}</b>
        {found.length > 0 && (
          <>
            {' '}
            que {found.length === 1 ? 'suma' : 'suman'} <b>{money.full(sum(found.map(signed)))}</b>
          </>
        )}{' '}
        <span className="muted">({rangeText(months)})</span>
      </p>
      {found.length > 0 &&
        (groups ? (
          <Groups key={view.grp} groups={groups} view={view} money={money} />
        ) : (
          <MovementTable list={sorted} money={money} order={view.ord} years={months.length > 12} />
        ))}
    </>
  );
}

// Lo escrito filtra al momento; a la dirección de la página llega tras una pausa.
function useSearch(saved: string): [string, (query: string) => void] {
  const [query, setQuery] = useState(saved);
  useEffect(() => setQuery(saved), [saved]);
  useEffect(() => {
    if (query === saved) return;
    const timer = setTimeout(() => go({ q: query }, true), TYPING_PAUSE);
    return () => clearTimeout(timer);
  }, [query]);
  return [query, setQuery];
}

function Groups({ groups, view, money }: { groups: ReturnType<typeof groupFlows>; view: View; money: Money }) {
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
                {view.grp === 'month' ? longMonth(group.name) : group.name} <small>{group.list.length.toLocaleString('es-ES')}</small>
              </span>
              <Amount value={group.total} money={money} />
            </button>
            {expanded && <MovementTable list={group.list} money={money} order={view.ord} years={view.grp !== 'month'} />}
          </li>
        );
      })}
    </ul>
  );
}

const Amount = ({ value, money }: { value: number; money: Money }) => (
  <span className={value > 0 ? 'amount good' : 'amount'}>
    {value > 0 && '+'}
    {money.full(value)}
  </span>
);

// Con `order`, los títulos ordenan. Con `compact` caben menos columnas: sobran la fecha y la cuenta.
export function MovementTable({ list, money, order, years = false, compact = false }: {
  list: Flow[];
  money: Money;
  order?: View['ord'];
  years?: boolean;
  compact?: boolean;
}) {
  const [shown, setShown] = useState(PAGE);
  const columns = (Object.keys(COLUMNS) as Order[]).filter((column) => !compact || (column !== 'date' && column !== 'account'));
  const cells: Record<Order, (flow: Flow) => React.ReactNode> = {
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
          Ver más ({(list.length - shown).toLocaleString('es-ES')} restantes)
        </button>
      )}
    </>
  );
}
