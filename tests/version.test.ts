import './spanish.ts';

import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';

import { readVersion, testVersion } from '../server/version.ts';
import { temporaryFolder } from './helpers.ts';

test('INT-14: lee la versión del paquete y no se inventa ninguna', () => {
  const folder = temporaryFolder();
  try {
    const file = folder.path('version.txt');
    assert.equal(readVersion(file), null);
    writeFileSync(file, 'v0.12\n');
    assert.equal(readVersion(file), 'v0.12');
    writeFileSync(file, 'otra cosa');
    assert.equal(readVersion(file), null);
  } finally {
    folder.remove();
  }
});

test('INT-14: en el PC se lee la última entrega y que es una prueba', () => {
  assert.equal(testVersion('entrega/v0.12\n'), 'v0.12 · prueba');
  assert.equal(testVersion('otra'), 'Prueba');
  assert.equal(testVersion(), 'Prueba');
});
