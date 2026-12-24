import { tr } from './language.ts';

import { readFileSync } from 'node:fs';

// El archivo solo existe en los paquetes: se escribe con el número de la entrega.
const FILE = new URL('./version.txt', import.meta.url);

// Versión del paquete, como «v0.7», o null si no se ha desplegado desde uno.
export function readVersion(file: URL | string = FILE): string | null {
  try {
    const text = readFileSync(file, 'utf8').trim();
    return /^v\d+\.\d+$/.test(text) ? text : null;
  } catch {
    return null;
  }
}

// En el PC no hay paquete: se indica la última entrega, por su etiqueta de Git, y que es una prueba.
export function testVersion(tag = ''): string {
  const number = /^entrega\/(v\d+\.\d+)$/.exec(tag.trim())?.[1];
  return number ? `${number} · ${tr('prueba', 'test')}` : tr('Prueba', 'Test');
}
