// Aviso al terminar de actualizar (ACT-3).

import { useEffect, useState } from 'react';

import { Arrow } from './pieces.tsx';

export interface Notice {
  text: string;
  detail?: string;
  failed?: boolean;
  // Hay algo que ver en el historial.
  history?: boolean;
}

const VISIBLE_MS = 9_000;

export function Toast({ notice, link, onClose }: { notice: Notice | null; link: string; onClose: () => void }) {
  // Con el ratón o el teclado encima no se cierra. Un fallo no se cierra solo.
  const [held, setHeld] = useState(false);
  useEffect(() => setHeld(false), [notice]);
  useEffect(() => {
    if (notice === null || notice.failed || held) return;
    const timer = setTimeout(onClose, VISIBLE_MS);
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
            {notice.history && (
              <a href={link} onClick={onClose}>
                Ver los cambios <Arrow />
              </a>
            )}
          </div>
          <button type="button" className="round" aria-label="Cerrar el aviso" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
