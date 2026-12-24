// Recuadro de carga: solo sale si hay que descargarlo todo (ACT-11).

import { useEffect, useRef } from 'react';

import type { FullReason } from '../server/sync.ts';
import { tr } from '../server/language.ts';
import { DOWNLOAD_REASONS } from './format.ts';

export function Loading({ reason, hasData }: { reason: FullReason | null; hasData: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  // Si se quita de en medio no vuelve a salir hasta la próxima descarga.
  useEffect(() => {
    if (reason === null) box.current!.close();
    else box.current!.showModal();
  }, [reason]);

  return (
    <dialog ref={box} className="loading" aria-labelledby="loading-title">
      {reason && (
        <>
          {/* El dibujo del icono: las barras salen del sobre por turnos. */}
          <svg viewBox="3 3 26 26" aria-hidden="true">
            <rect x="7" y="13" width="5" height="11" rx="1.2" fill="#338ced" />
            <rect x="13.5" y="9" width="5" height="15" rx="1.2" fill="#f47230" />
            <rect x="20" y="4.5" width="5" height="19.5" rx="1.2" fill="#00b894" />
            <path d="M4.5 16.2 16 22.6l11.5-6.4v8.6a2.7 2.7 0 0 1-2.7 2.7H7.2a2.7 2.7 0 0 1-2.7-2.7z" />
          </svg>
          <h2 id="loading-title">{tr('Descargando todo de YNAB', 'Downloading everything from YNAB')}</h2>
          <p>{DOWNLOAD_REASONS[reason]}</p>
          <p className="muted">
            {tr('Puede tardar un poco.', 'This may take a while.')}
            {hasData && tr(' Si sigues mirando, verás los datos de antes hasta que termine.', ' If you keep looking, you will see the previous data until it finishes.')}
          </p>
          {hasData && (
            <button type="button" onClick={() => box.current!.close()}>
              {tr('Seguir mirando', 'Keep looking')}
            </button>
          )}
        </>
      )}
    </dialog>
  );
}
