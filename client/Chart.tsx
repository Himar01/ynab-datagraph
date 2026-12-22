import { useEffect, useRef } from 'react';
// @ts-expect-error: archivo externo aprobado, se sirve tal cual y no trae tipos.
import { init } from '/vendor/echarts-6.1.0/echarts.esm.min.js';

export interface ChartClick {
  dataIndex: number;
  seriesId: string;
  // Lo que se pasó como dato, con su identificador si lo tiene.
  data: { id?: string; name?: string; target?: string } | number | null;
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

  useEffect(() => {
    const element = box.current!;
    const instance = init(element, null, { renderer: 'svg' });
    chart.current = instance;
    // En pantallas táctiles, tocar enseña el dato; para entrar está la lista.
    instance.on('click', (event: ChartClick) => {
      if (window.matchMedia('(hover: hover)').matches) latest.current?.(event);
    });
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      instance.dispose();
    };
  }, []);

  useEffect(() => {
    chart.current.setOption(option, { notMerge: true });
  }, [option]);

  return <div ref={box} className="chart" style={{ height }} role="img" aria-label={label} />;
}
