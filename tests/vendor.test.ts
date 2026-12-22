// Las piezas externas aprobadas no pueden cambiar sin que falle esta prueba.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { test } from 'node:test';

const VENDOR = 'web/vendor';
const APPROVED: Record<string, string> = {
  // ECharts 6.1.0: igual en npm y en github.com/apache/echarts.
  'web/vendor/echarts-6.1.0/echarts.esm.min.js': '28515f26aa57f87eb1e4ed4eb446927eaf329b5f5e02b4bfd4b0264fea40d1da',
};

function files(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = `${folder}/${name}`;
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

test('solo hay código externo aprobado, y sin modificar', () => {
  const code = files(VENDOR).filter((path) => !/\/(LICENSE|NOTICE)[^/.]*$/.test(path));
  const found = Object.fromEntries(
    code.map((path) => [path, createHash('sha256').update(readFileSync(path)).digest('hex')]),
  );
  assert.deepEqual(found, APPROVED);
});
