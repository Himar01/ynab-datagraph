// Aviso en una esquina: al terminar de actualizar (ACT-3, ACT-10) y tras una revisión semanal (ACT-12).

import { useEffect, useState } from 'react';

import type { Changes } from '../server/changes.ts';
import { LOCALE, tr } from '../server/language.ts';
import { sampleChanges } from './calc.ts';
import { monthName } from './format.ts';
import type { Money } from './format.ts';
import { Arrow } from './pieces.tsx';

export interface Notice {
  text: string;
  detail?: string;
  failed?: boolean;
  // Hay algo que ver en el historial.
  history?: boolean;
  // Para enseñar unos cuantos como ejemplo.
  changes?: Changes | null;
  // No se cierra solo.
  stays?: boolean;
}

const VISIBLE_MS = 9_000;
// Con ejemplos hay más que leer.
const VISIBLE_LONG_MS = 16_000;
const EXAMPLES = 4;

export function Toast({ notice, link, money, onClose }: { notice: Notice | null; link: string; money: Money; onClose: () => void }) {
  // Con el ratón o el teclado encima no se cierra. Un fallo no se cierra solo.
  const [held, setHeld] = useState(false);
  useEffect(() => setHeld(false), [notice]);
  useEffect(() => {
    if (notice === null || notice.failed || notice.stays || held) return;
    const timer = setTimeout(onClose, notice.changes ? VISIBLE_LONG_MS : VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [notice, held]);

  return (
    <div role="status">
      {notice && (
        <div className="toast" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={notice.failed ? 'M12 7v6M12 16.5v.5M12 3l9.5 17h-19z' : 'M5 12.5l4.5 4.5L19 7.5'} />
          </svg>
          <div>
            <b>{notice.text}</b>
            {notice.detail && <small>{notice.detail}</small>}
          </div>
          <button type="button" className="round" aria-label={tr('Cerrar el aviso', 'Dismiss')} onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          {notice.changes && <Examples changes={notice.changes} money={money} />}
          {notice.history && (
            <a href={link} onClick={onClose}>
              {tr('Ver los cambios', 'See the changes')} <Arrow />
            </a>
          )}
        </div>
      )}
    </div>
  );
}

function Examples({ changes, money }: { changes: Changes; money: Money }) {
  const { added, edited, removed, assigned, rest } = sampleChanges(changes, EXAMPLES);
  return (
    <ul className="examples">
      {added.map((item) => (
        <li key={item.id}>
          <small>{tr('Nuevo', 'New')}</small> <span>{item.payee}</span> <span className="amount">{money.full(item.amount)}</span>
        </li>
      ))}
      {edited.map(({ before, after }) => (
        <li key={after.id}>
          <small>{tr('Editado', 'Edited')}</small> <span>{after.payee}</span>{' '}
          <span className="amount">
            {before.amount !== after.amount && <><del>{money.full(before.amount)}</del> <span aria-label={tr('ahora', 'now')}>→</span> </>}
            {money.full(after.amount)}
          </span>
        </li>
      ))}
      {removed.map((item) => (
        <li key={item.id}>
          <small>{tr('Borrado', 'Deleted')}</small> <del>{item.payee}</del> <span className="amount">{money.full(item.amount)}</span>
        </li>
      ))}
      {assigned.map((item) => (
        <li key={`${item.month} ${item.category}`}>
          <small>{tr('Asignado', 'Assigned')}</small> <span>{item.category} <small>{monthName(item.month)}</small></span>{' '}
          <span className="amount"><del>{money.short(item.before)}</del> <span aria-label={tr('ahora', 'now')}>→</span> {money.short(item.after)}</span>
        </li>
      ))}
      {rest > 0 && <li><small>{tr(`Y ${rest.toLocaleString(LOCALE)} más`, `And ${rest.toLocaleString(LOCALE)} more`)}</small></li>}
    </ul>
  );
}
