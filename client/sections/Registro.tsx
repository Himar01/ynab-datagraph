// Los movimientos de una cuenta, como en YNAB, para comprobar que todo está bien sincronizado (MOV-6).

import { useMemo, useState } from 'react';

import type { Movement } from '../../server/movements.ts';
import { tr } from '../../server/language.ts';
import { getRegister } from '../api.ts';
import type { OverviewResponse } from '../api.ts';
import { searchFlows, signed, sum } from '../calc.ts';
import type { Line } from '../calc.ts';
import { ofPeriod, plural } from '../format.ts';
import { FilterBar } from '../parts.tsx';
import type { Context } from '../parts.tsx';
import { monthsIn, samePeriod } from '../period.ts';
import { go } from '../useView.ts';
import { LOAD_ERROR, useLoaded } from '../useLoaded.ts';
import { MovementTable, OrderSelect, useSearch, useSorted } from './Movimientos.tsx';

// Aquí todo lleva ya el signo de la cuenta, y un ingreso conserva el nombre de su categoría.
const toLine = ({ date, amount, payee, category, account, memo }: Movement): Line => ({
  date, payeeName: payee, categoryName: category, accountName: account, memo, isIncome: false, amount: 0 - amount,
});

export function Registro({ overview, context }: { overview: OverviewResponse; context: Context }) {
  const { model, view, money, period } = context;
  const [showClosed, setShowClosed] = useState(false);
  const { accounts } = overview;
  const chosen = accounts.find((account) => account.id === view.a) ?? accounts[0];
  const { data, failed } = useLoaded(async () => (chosen ? getRegister(chosen.id) : []), `${chosen?.id} ${overview.sync.syncedAt}`);
  const [query, setQuery] = useSearch(view.q);
  const all = useMemo(() => (data ?? []).map(toLine), [data]);
  const inside = useMemo(() => all.filter((line) => line.date >= period.from && line.date <= period.to), [all, period]);
  const found = useMemo(() => searchFlows(inside, query), [inside, query]);
  const order = view.ord || '-date';
  const sorted = useSorted(found, order);
  const closed = accounts.filter((account) => account.closed && account.id !== chosen?.id).length;
  const complete = query.trim() === '' && samePeriod(period, model.span);

  return (
    <>
      <h1>{tr('Movimientos', 'Transactions')}</h1>
      <p className="muted lead-small">{tr('Cada cuenta como en YNAB, con sus traspasos y su saldo inicial. Sirve para comprobar que los datos coinciden.', 'Each account as in YNAB, with its transfers and starting balance. Use it to check that the data matches.')}</p>
      <div className="accounts" role="group" aria-label={tr('Cuenta', 'Account')}>
        {accounts
          .filter((account) => !account.closed || showClosed || account.id === chosen?.id)
          .map((account) => {
            const gap = account.balance - account.computedBalance;
            return (
              <button key={account.id} type="button" aria-pressed={account.id === chosen?.id} onClick={() => go({ a: account.id })}>
                <span>{account.name}</span>
                <strong>{money.full(account.balance)}</strong>
                <small className={gap === 0 ? 'good' : 'bad'}>{gap === 0 ? tr('✓ Coincide con YNAB', '✓ Matches YNAB') : `${tr('Diferencia de', 'Difference of')} ${money.full(gap)}`}</small>
              </button>
            );
          })}
      </div>
      {closed > 0 && (
        <button type="button" className="link" onClick={() => setShowClosed(!showClosed)}>
          {showClosed ? tr('Ocultar las cuentas cerradas', 'Hide the closed accounts') : `${tr('Ver', 'Show')} ${plural(closed, tr('cuenta cerrada', 'closed account'), tr('cuentas cerradas', 'closed accounts'))}`}
        </button>
      )}
      <div className="register">
        <FilterBar context={context} datesOnly />
        <div className="finder">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={tr('Buscar beneficiario, categoría o nota', 'Search payee, category or memo')}
            aria-label={tr('Buscar en los movimientos', 'Search the transactions')}
            maxLength={100}
          />
          <OrderSelect order={order} />
        </div>
      </div>
      {failed && <p className="bad">{LOAD_ERROR}</p>}
      {data && (
        <>
          <p className="lead-small" role="status">
            <b>{plural(found.length, tr('movimiento', 'transaction'), tr('movimientos', 'transactions'))}</b>
            {found.length > 0 && (
              <>
                {' '}
                {tr(found.length === 1 ? 'que suma' : 'que suman', 'adding up to')} <b>{money.full(sum(found.map(signed)))}</b>
              </>
            )}{' '}
            <span className="muted">{complete ? tr('desde el principio, el saldo de la cuenta', 'from the beginning, the account balance') : ofPeriod(period)}</span>
          </p>
          {found.length > 0 && <MovementTable key={chosen?.id} list={sorted} money={money} order={order} years={monthsIn(period).length > 12} without={['account']} />}
        </>
      )}
    </>
  );
}
