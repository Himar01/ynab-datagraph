import { useEffect, useRef } from 'react';
// @ts-expect-error: archivo externo aprobado, se sirve tal cual y no trae tipos.
import { init } from '/vendor/echarts-6.1.0/echarts.esm.min.js';

interface ChartClick {
  dataIndex: number;
  seriesId: string;
}

interface Props {
  label: string;
  option: object;
  onClick?: (event: ChartClick) => void;
}

export function Chart({ label, option, onClick }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<any>(null);
  const click = useRef(onClick);
  click.current = onClick;

  useEffect(() => {
    const instance = init(box.current, null, { renderer: 'svg' });
    chart.current = instance;
    // En pantallas táctiles, tocar enseña el dato; para entrar está la lista.
    instance.on('click', (event: ChartClick) => {
      if (window.matchMedia('(hover: hover)').matches) click.current?.(event);
    });
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(box.current!);
    return () => {
      observer.disconnect();
      instance.dispose();
    };
  }, []);

  useEffect(() => {
    chart.current.setOption(option, { notMerge: true });
  }, [option]);

  return <div ref={box} className="chart" role="img" aria-label={label} />;
}
