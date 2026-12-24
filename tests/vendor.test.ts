// Las piezas externas aprobadas no pueden cambiar sin que falle esta prueba.

import './spanish.ts';

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { test } from 'node:test';

const VENDOR = ['web/vendor', 'client/vendor'];
const APPROVED: Record<string, string> = {
  // ECharts 6.1.0: igual en npm y en github.com/apache/echarts.
  'web/vendor/echarts-6.1.0/echarts.esm.min.js': '28515f26aa57f87eb1e4ed4eb446927eaf329b5f5e02b4bfd4b0264fea40d1da',
  // React 19.3.1 y scheduler 0.28.0: extraídos de los paquetes de npm con firma válida.
  'client/vendor/react-dom/cjs/react-dom-client.production.js': 'a319b413b7a19ee34422d9a12a8e7afd003c07846716d278ba1a0898e8cb6251',
  'client/vendor/react-dom/cjs/react-dom.production.js': '7a05d7f7bb2b02aae84018a88d4815a2181eef48d2cb8172d403eaa2b131eefd',
  'client/vendor/react-dom/client.js': '00e348ab3d6bc2eef908345d0bc4e008c95bcfecec060dfda5c4967953761396',
  'client/vendor/react-dom/index.js': 'ba1a3e33489f868371561777607e3ee5091df0f7ea3f1a10f789d6b86e4c1505',
  'client/vendor/react-dom/package.json': '89d54f11575c9b0f7819962d9d72a31970dfb4d103f07e8b1d1b37e6d1fc3258',
  'client/vendor/react/cjs/react-jsx-runtime.production.js': '1e46f15002696985e80c61d47aaa30dabb03c954270a690f5f7dfbbacfa9002b',
  'client/vendor/react/cjs/react.production.js': '0b5529981841afa1b58c76ba85c29bb681ff5f07cd8cde6a10b967d3915b8e1c',
  'client/vendor/react/index.js': '60caffdecbdc5db3bc4ec4e83df9488345ccb271d07533b9210bf5750918d97e',
  'client/vendor/react/jsx-runtime.js': 'b392951a77d0a2e6a6bd017e49d768481ae5b63c4109c6c31f622cf7b2433edc',
  'client/vendor/react/package.json': '9cc9c3de5441a2eea7f41f52f3f2a15a4fc51f90c0b72741f0d7638643a85e67',
  'client/vendor/scheduler/cjs/scheduler.production.js': '679adff761d31e9426604f80c0e99be44a3e6f4c6834b0218ecf0312a67c171f',
  'client/vendor/scheduler/index.js': '145965504d60007bc25486ab930b0367867dcd5d579ccd343c148d69349a7cfb',
  'client/vendor/scheduler/package.json': '06290718f22bcd93f29eaa1ac8d2ec9a7592ba4fec12bf1230e7cdd9a871b324',
};

function files(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = `${folder}/${name}`;
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

test('solo hay código externo aprobado, y sin modificar', () => {
  const code = VENDOR.flatMap(files).filter((path) => !/\/(LICENSE|NOTICE)[^/.]*$/.test(path));
  const found = Object.fromEntries(
    code.map((path) => [path, createHash('sha256').update(readFileSync(path)).digest('hex')]),
  );
  assert.deepEqual(found, APPROVED);
});
