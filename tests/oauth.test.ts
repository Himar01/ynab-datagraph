import './spanish.ts';

import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';

import { YnabAuth } from '../server/ynab/oauth.ts';
import { fakeNetwork, temporaryFolder } from './helpers.ts';

const CONFIG = { clientId: 'cliente', clientSecret: 'secreto', redirectUri: 'http://app.test/oauth/callback', planId: null };

function grant(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { access_token: 'a1', refresh_token: 'r1', expires_in: 7200, scope: 'read-only', ...extra };
}

async function login(responses: [number, unknown][]) {
  const folder = temporaryFolder();
  const file = folder.path('token.json');
  const { calls, request } = fakeNetwork(responses);
  const auth = new YnabAuth(CONFIG, file, request);
  const url = new URL(auth.startLogin());
  const finish = () => auth.finishLogin('codigo', url.searchParams.get('state') ?? '');
  return { auth, url, finish, file, calls, request, folder };
}

test('pide permiso de solo lectura y guarda el acceso concedido', async () => {
  const { auth, url, finish, file, calls, folder } = await login([[200, grant()]]);
  assert.equal(url.searchParams.get('scope'), 'read-only');
  await finish();
  assert.equal(auth.connected, true);
  assert.equal(await auth.accessToken(), 'a1');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).refreshToken, 'r1');
  assert.equal(calls[0]?.url, 'https://app.ynab.com/oauth/token');
  folder.remove();
});

for (const scope of ['public', undefined]) {
  test(`descarta el acceso si el permiso recibido es ${scope}`, async () => {
    const { auth, finish, file, folder } = await login([[200, grant({ scope })]]);
    await assert.rejects(finish(), /solo lectura/);
    assert.equal(auth.connected, false);
    assert.equal(existsSync(file), false);
    folder.remove();
  });
}

test('rechaza una respuesta que no se inició desde la app', async () => {
  const { auth, calls, folder } = await login([]);
  await assert.rejects(auth.finishLogin('codigo', 'otro'), /caducado/);
  assert.equal(calls.length, 0);
  folder.remove();
});

function expired(responses: [number, unknown][]) {
  const folder = temporaryFolder();
  const file = folder.path('token.json');
  writeFileSync(file, JSON.stringify({ accessToken: 'viejo', refreshToken: 'r0', expiresAt: 0 }));
  const { calls, request } = fakeNetwork(responses);
  return { auth: new YnabAuth(CONFIG, file, request), file, calls, folder };
}

test('renueva una sola vez aunque se pida varias veces a la vez', async () => {
  const { auth, file, calls, folder } = expired([[200, grant({ access_token: 'a2', refresh_token: 'r2' })]]);
  assert.deepEqual(await Promise.all([auth.accessToken(), auth.accessToken()]), ['a2', 'a2']);
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).refreshToken, 'r2');
  folder.remove();
});

test('descarta el acceso si al renovar deja de ser de solo lectura', async () => {
  const { auth, file, folder } = expired([[200, grant({ scope: 'public' })]]);
  await assert.rejects(auth.accessToken(), /solo lectura/);
  assert.equal(auth.connected, false);
  assert.equal(existsSync(file), false);
  folder.remove();
});

test('conserva el acceso si YNAB falla temporalmente', async () => {
  const { auth, file, folder } = expired([[503, {}]]);
  await assert.rejects(auth.accessToken());
  assert.equal(auth.connected, true);
  assert.equal(existsSync(file), true);
  folder.remove();
});
