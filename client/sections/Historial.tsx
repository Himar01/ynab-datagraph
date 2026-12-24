// Qué cambió en YNAB cada vez que se pulsó «Actualizar» (ACT-4) y en cada revisión semanal (ACT-9).

import { useState } from 'react';
import type { ReactNode } from 'react';

import type { HistoryEntry } from '../../server/history.ts';
import type { Movement } from '../../server/movements.ts';
import { LOCALE, tr } from '../../server/language.ts';
import { getChanges, getHistory } from '../api.ts';
import { editedFields, toggle } from '../calc.ts';
import { changesText, dateTime, monthName, shortDate } from '../format.ts';
import type { Money } from '../format.ts';
import { Arrow } from '../pieces.tsx';
import { LOAD_ERROR, useLoaded } from '../useLoaded.ts';
import { Amount } from './Movimientos.tsx';

const PAGE = 50;

export function Historial({ syncedAt, money }: { syncedAt: string; money: Money }) {
  const { data, failed } = useLoaded(getHistory, syncedAt);
  const [open, setOpen] = useState<number[] | null>(null);
  if (failed) return <p className="bad">{LOAD_ERROR}</p>;
  // La más reciente sale ya abierta.
  const expanded = open ?? (data ?? []).slice(0, 1).map((entry) => entry.id);
  return (
    <>
      <h1>{tr('Historial de cambios', 'Change history')}</h1>
      <p className="muted lead-small">
        {tr('Lo que había cambiado en YNAB cada vez que pulsaste «Actualizar» y en las revisiones semanales, que la app hace sola. La fecha es la de la actualización: YNAB no dice cuándo se hizo cada cambio.', 'What had changed in YNAB each time you pressed “Refresh” and in the weekly reviews, which the app does on its own. The date is when it was refreshed: YNAB does not say when each change was made.')}
      </p>
      {data?.length === 0 && <p className="empty">{tr('Todavía no hay cambios guardados. Aparecerán la próxima vez que actualices y haya algo nuevo.', 'No changes saved yet. They will appear the next time you refresh and there is something new.')}</p>}
      <ul className="log">
        {data?.map((entry) => {
          const isOpen = expanded.includes(entry.id);
          return (
            <li key={entry.id}>
              <button type="button" className="entry" aria-expanded={isOpen} onClick={() => setOpen(toggle(expanded.map(String), String(entry.id)).map(Number))}>
                <Arrow turned={isOpen} />
                <b>{dateTime(entry.at)}</b>
                <span>
                  {changesText(entry.counts)}
                  {entry.weekly && <small>{tr('Revisión semanal', 'Weekly review')}</small>}
                </span>
              </button>
              {isOpen && <Detail entry={entry} money={money} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Detail({ entry, money }: { entry: HistoryEntry; money: Money }) {
  const full = entry.counts.downloaded > 0;
  const { data, failed } = useLoaded(async () => (full ? null : getChanges(entry.id)), String(entry.id));
  const line = (item: Movement, name: ReactNode = item.payee) => (
    <>
      <span className="muted">{shortDate(item.date)}</span>
      <span>
        {name}
        <small>{[item.category, item.account, item.memo].filter(Boolean).join(' · ')}</small>
      </span>
      <Amount value={item.amount} money={money} />
    </>
  );
  const text = (value: string | number): string => (typeof value === 'number' ? money.full(value) : value || tr('vacío', 'empty'));
  return (
    <div className="inside">
      {full && <p className="muted">{tr('Se descargó todo de YNAB, sin nada con lo que compararlo. A partir de ahí se anota cada cambio.', 'Everything was downloaded from YNAB, with nothing to compare it with. From then on, every change is recorded.')}</p>}
      {failed && <p className="bad">{LOAD_ERROR}</p>}
      {data && (
        <>
          <Part title={tr('Nuevos', 'New')} items={data.added.map((item) => line(item))} />
          <Part
            title={tr('Editados', 'Edited')}
            items={data.edited.map(({ before, after }) =>
              line(after, (
                <>
                  {after.payee}
                  {editedFields(before, after).map((field) => (
                    <span key={field.name} className="edit">
                      {field.name}: <del>{text(field.before)}</del> <span aria-label={tr('ahora', 'now')}>→</span> <b>{text(field.after)}</b>
                    </span>
                  ))}
                </>
              )),
            )}
          />
          <Part title={tr('Borrados', 'Deleted')} items={data.removed.map((item) => line(item, <del>{item.payee}</del>))} />
          <Part
            title={tr('Asignaciones', 'Assignments')}
            items={data.assigned.map((item) => (
              <>
                <span className="muted">{monthName(item.month).slice(0, 3)} {item.month.slice(2, 4)}</span>
                <span>{item.category}</span>
                <span className="amount">
                  <del>{money.short(item.before)}</del> <span aria-label={tr('ahora', 'now')}>→</span> <b>{money.short(item.after)}</b>
                </span>
              </>
            ))}
          />
        </>
      )}
    </div>
  );
}

function Part({ title, items }: { title: string; items: ReactNode[] }) {
  const [shown, setShown] = useState(PAGE);
  if (items.length === 0) return null;
  return (
    <>
      <h2>
        {title} <small>{items.length.toLocaleString(LOCALE)}</small>
      </h2>
      <ul className="lines">{items.slice(0, shown).map((item, index) => <li key={index}>{item}</li>)}</ul>
      {items.length > shown && (
        <button type="button" className="link" onClick={() => setShown(shown + PAGE)}>
          {tr('Ver más', 'Show more')} ({(items.length - shown).toLocaleString(LOCALE)} {tr('restantes', 'left')})
        </button>
      )}
    </>
  );
}
