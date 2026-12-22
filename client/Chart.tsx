import { useEffect, useRef } from 'react';
// @ts-expect-error: archivo externo aprobado, se sirve tal cual y no trae tipos.
import { init } from '/vendor/echarts-6.1.0/echarts.esm.min.js';

import { useCalm } from './theme.ts';

export interface ChartClick {
  // Posición en el eje. -1 si el gráfico no tiene ejes.
  index: number;
  // Serie pulsada. Vacía si se ha pulsado la columna, fuera de sus barras.
  series: string;
  // Lo que se pasó como dato.
  data: { id?: string; name?: string; source?: string; target?: string } | null;
}

interface Props {
  label: string;
  option: object;
  // En píxeles, si depende de los datos. Sin ella manda la hoja de estilos.
  height?: number;
  onClick?: (event: ChartClick) => void;
}

export function Chart({ label, option, height, onClick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<any>(null);
  const latest = useRef(onClick);
  latest.current = onClick;
  const calm = useCalm();

  useEffect(() => {
    const element = box.current!;
    const instance = init(element, null, { renderer: 'svg' });
    chart.current = instance;
    const hasAxis = (): boolean => (instance.getOption()?.xAxis ?? []).length > 0;
    const positionAt = (x: number): number => (hasAxis() ? instance.convertFromPixel({ xAxisIndex: 0 }, x) : -1);
    const pick = (event: ChartClick) => {
      latest.current?.(event);
      instance.dispatchAction({ type: 'hideTip' });
    };
    let onData = false;
    instance.on('click', ({ componentType, seriesId, data, event }: any) => {
      if (componentType !== 'series') return;
      onData = true;
      pick({ index: positionAt(event.offsetX), series: seriesId, data: typeof data === 'object' ? data : null });
    });
    // Acertar en una línea o en una barra pequeña es difícil, sobre todo con el dedo: vale toda la columna, también su fecha.
    instance.getZr().on('click', ({ offsetX }: { offsetX: number }) => {
      if (!onData && hasAxis() && instance.containPixel({ gridIndex: 0 }, [offsetX, element.clientHeight / 2])) {
        pick({ index: positionAt(offsetX), series: '', data: null });
      }
      onData = false;
    });
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.dispose();
    };
  }, []);

  useEffect(() => {
    chart.current.setOption({ animationDuration: 250, animationDurationUpdate: 250, animationEasingUpdate: 'cubicOut', ...option, ...(calm && { animation: false }) }, { notMerge: true });
  }, [option, calm]);

  return <div ref={box} className={onClick ? 'chart pick' : 'chart'} style={{ height }} role="img" aria-label={label} />;
}
