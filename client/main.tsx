import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import type { Dataset } from '../server/dataset.ts';
import type { Settings } from '../server/settings.ts';
import { getData, getOverview, requestSync, saveSettings } from './api.ts';
import type { OverviewResponse } from './api.ts';
import { applyFilters, openDataset, periodMonths, zoomedMonths } from './calc.ts';
import type { Model } from './calc.ts';
import { moneyFormat } from './format.ts';
import { FilterBar, lengthOf, zoomOf } from './parts.tsx';
import { Ajustes } from './sections/Ajustes.tsx';
import { Flujo } from './sections/Flujo.tsx';
import { Gastos } from './sections/Gastos.tsx';
import { Movimientos } from './sections/Movimientos.tsx';
import { Patrimonio, accountProblems } from './sections/Patrimonio.tsx';
import { Resumen } from './sections/Resumen.tsx';
import { LOCAL } from './state.ts';
import type { Section } from './state.ts';
import { linkTo, useView } from './useView.ts';

const CONNECTION_ERROR = 'No se ha podido conectar con la app. Comprueba que sigue en marcha.';
const HIDE_KEY = 'ocultar-importes';

// Los ajustes se abren desde la cabecera: en el menú del móvil no caben seis.
const MENU: Record<Exclude<Section, 'ajustes'>, { name: string; icon: string }> = {
  resumen: { name: 'Resumen', icon: 'M4 11l8-7 8 7v9H4z' },
  gastos: { name: 'Gastos', icon: 'M5 20v-7M12 20V4M19 20v-11' },
  flujo: { name: 'Flujo', icon: 'M7 20V5M3 9l4-4 4 4M17 4v15M13 15l4 4 4-4' },
  patrimonio: { name: 'Patrimonio', icon: 'M3 17l6-6 4 4 8-9M15 6h6v6' },
  movimientos: { name: 'Movimientos', icon: 'M4 6h16M4 12h16M4 18h10' },
};

function App() {
  const view = useView();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [data, setData] = useState<Dataset | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const model = useMemo(() => (data && settings ? openDataset(data, settings) : null), [data, settings]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useHiddenAmounts();

  const load = useCallback(async (): Promise<OverviewResponse> => {
    const [nextOverview, { settings: nextSettings, ...nextData }] = await Promise.all([getOverview(), getData()]);
    setOverview(nextOverview);
    setData(nextData);
    setSettings(nextSettings);
    return nextOverview;
  }, []);

  useEffect(() => {
    load().catch(() => setError(CONNECTION_ERROR));
  }, [load]);

  // El servidor puede estar sincronizando al abrir la página: se espera a que termine.
  useEffect(() => {
    if (!overview?.sync.running) return;
    const timer = setTimeout(() => {
      getOverview().then((next) => (next.sync.running ? setOverview(next) : load())).catch(() => setError(CONNECTION_ERROR));
    }, 1500);
    return () => clearTimeout(timer);
  }, [overview, load]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view.s]);

  const money = useMemo(() => moneyFormat(overview?.currency ?? null, hidden), [overview?.currency?.iso_code, hidden]);

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      const before = overview?.sync.syncedAt;
      await requestSync();
      const next = await load();
      // El servidor deja pasar 30 segundos entre sincronizaciones.
      const unchanged = next.sync.syncedAt === before && !next.sync.error;
      setNotice(unchanged ? 'Los datos ya son recientes. Espera 30 segundos para volver a actualizar.' : null);
    } catch {
      setError(CONNECTION_ERROR);
    } finally {
      setBusy(false);
    }
  }

  async function save(next: Settings): Promise<string | null> {
    try {
      setSettings(await saveSettings(next));
      return null;
    } catch (problem) {
      return problem instanceof TypeError ? CONNECTION_ERROR : (problem as Error).message;
    }
  }

  const problems = [error ?? overview?.sync.error, ...(overview ? accountProblems(overview, money) : [])].filter(Boolean);
  const version = overview && <small className="version">{overview.version ?? 'En desarrollo'}</small>;
  return (
    <div className="app">
      <nav className="main-nav" aria-label="Secciones">
        <p>YNAB Datagraph {version}</p>
        {(Object.keys(MENU) as (keyof typeof MENU)[]).map((section) => (
          <a key={section} href={linkTo(view, { ...LOCAL, s: section })} aria-current={view.s === section ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={MENU[section].icon} />
            </svg>
            {MENU[section].name}
          </a>
        ))}
      </nav>

      <main>
        <header>
          <p className="muted" role="status">
            {overview?.planName && <b>{overview.planName}</b>} {notice ?? syncText(overview)}
          </p>
          <div>
            <button type="button" aria-label={hidden ? 'Mostrar importes' : 'Ocultar importes'} onClick={() => setHidden(!hidden)}>
              <span>
                {hidden ? 'Mostrar' : 'Ocultar'}
                <span className="wide"> importes</span>
              </span>
            </button>
            <button type="button" onClick={refresh} disabled={busy}>
              {busy ? 'Actualizando…' : 'Actualizar'}
            </button>
            <a className="icon-link" href={linkTo(view, { ...LOCAL, s: 'ajustes' })} aria-label="Ajustes" title="Ajustes" aria-current={view.s === 'ajustes' ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5" />
              </svg>
            </a>
          </div>
        </header>

        {overview?.mode === 'demo' && <p className="notice">Estás viendo datos ficticios. No hay ninguna cuenta de YNAB conectada.</p>}
        {overview?.connected === false && (
          <p className="notice">
            La app no está conectada a YNAB. <a href="/oauth/start">Autorizar acceso de solo lectura</a>
          </p>
        )}
        {problems.map((problem) => (
          <p key={problem} className="notice bad" role="alert">
            {problem}
          </p>
        ))}

        {overview?.sync.syncedAt && model && (view.s === 'ajustes' ? <Ajustes model={model} onSave={save} /> : <Body model={model} overview={overview} money={money} />)}
        {version && <footer>YNAB Datagraph {version}</footer>}
      </main>
    </div>
  );
}

function Body({ model, overview, money }: { model: Model; overview: OverviewResponse; money: ReturnType<typeof moneyFormat> }): ReactNode {
  const view = useView();
  const end = model.months.includes(view.m) ? view.m : model.current;
  const length = lengthOf(view);
  const flows = useMemo(() => applyFilters(model.flows, { accounts: view.xa, categories: view.xc }), [model, view.xa.join(), view.xc.join()]);
  const zoom = zoomOf(view);
  const months = useMemo(() => {
    const zoomed = zoomedMonths(model, zoom);
    return zoomed.length > 0 ? zoomed : periodMonths(model, end, length);
  }, [model, end, length, zoom]);
  const month = months.at(-1)!;
  const props = { model, view, money, month, months, flows };

  // Al cambiar de sección o de nivel, el teclado y los lectores de pantalla siguen en el título nuevo.
  const place = [view.s, view.l, view.g, view.c, view.p, view.o].join();
  const previous = useRef(place);
  useEffect(() => {
    if (previous.current === place) return;
    previous.current = place;
    const title = document.querySelector('h1');
    title?.setAttribute('tabindex', '-1');
    title?.focus({ preventScroll: true });
  }, [place]);

  return (
    <>
      <FilterBar context={props} months={months} />
      {view.s === 'resumen' && <Resumen {...props} />}
      {view.s === 'gastos' && <Gastos {...props} />}
      {view.s === 'flujo' && <Flujo {...props} />}
      {view.s === 'patrimonio' && <Patrimonio {...props} overview={overview} />}
      {view.s === 'movimientos' && <Movimientos {...props} />}
    </>
  );
}

function syncText(overview: OverviewResponse | null): string {
  if (overview === null) return 'Cargando…';
  if (overview.sync.running) return 'Sincronizando…';
  if (overview.sync.syncedAt === null) return 'Todavía no se ha sincronizado';
  const when = new Date(overview.sync.syncedAt).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return `Actualizado: ${when}`;
}

// Se recuerda solo en este dispositivo.
function useHiddenAmounts(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === '1');
  return [
    hidden,
    (next) => {
      localStorage.setItem(HIDE_KEY, next ? '1' : '0');
      setHidden(next);
    },
  ];
}

createRoot(document.getElementById('root')!).render(<App />);
