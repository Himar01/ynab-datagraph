import { readFileSync } from 'node:fs';

// El archivo solo existe en los paquetes: se escribe con el número de la entrega.
const FILE = new URL('./version.txt', import.meta.url);

// Versión en marcha, como «v0.7», o null si no se ha desplegado desde un paquete.
export function readVersion(file: URL | string = FILE): string | null {
  try {
    const text = readFileSync(file, 'utf8').trim();
    return /^v\d+\.\d+$/.test(text) ? text : null;
  } catch {
    return null;
  }
}
