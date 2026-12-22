import { useEffect, useRef } from 'react';
// @ts-expect-error: archivo externo aprobado, se sirve tal cual y no trae tipos.
import { init } from '/vendor/echarts-6.1.0/echarts.esm.min.js';

import { attachGestures } from './gestures.ts';
import type { Zoom } from './gestures.ts';

export interface ChartClick {
  dataIndex: number;
  seriesId: string;
  // Lo que se pasó como dato, con su identificador si lo tiene.
  data: { id?: string; name?: string; target?: string } | number | null;
}

interface Props {
  label: string;
  option: object;
  zoom?: Zoom;
  // En píxeles, si depende de los datos. Sin ella manda la hoja de estilos.
  height?: number;
  onClick?: (event: ChartClick) => void;
}

export function Chart({ label, option, zoom, height, onClick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<any>(null);
  const latest = useRef({ zoom, onClick });
  latest.current = { zoom, onClick };

  useEffect(() => {
    const element = box.current!;
    const instance = init(element, null, { renderer: 'svg' });
    chart.current = instance;
    // En pantallas táctiles, tocar enseña el dato; para entrar está la lista.
    instance.on('click', (event: ChartClick) => {
      if (window.matchMedia('(hover: hover)').matches) latest.current.onClick?.(event);
    });
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(element);

    const count = (): number => {
      const span = latest.current.zoom?.span;
      return span ? span.to - span.from + 1 : 1;
    };
    // Separación entre dos meses o días seguidos.
    const step = (): number => Math.abs(instance.convertToPixel({ xAxisIndex: 0 }, 1) - instance.convertToPixel({ xAxisIndex: 0 }, 0));
    const detach = attachGestures(element, {
      zoom: () => latest.current.zoom,
      width: () => step() * count(),
      anchorAt: (clientX) => {
        const first = instance.convertToPixel({ xAxisIndex: 0 }, 0);
        const position = (clientX - element.getBoundingClientRect().left - first) / step() + 0.5;
        return Number.isFinite(position) ? Math.max(0, Math.min(1, position / count())) : 0.5;
      },
      onStart: () => instance.dispatchAction({ type: 'hideTip' }),
    });
    return () => {
      detach();
      observer.disconnect();
      instance.dispose();
    };
  }, []);

  useEffect(() => {
    chart.current.setOption(option, { notMerge: true });
  }, [option]);

  return <div ref={box} className="chart" style={{ height }} role="img" aria-label={label} />;
}
