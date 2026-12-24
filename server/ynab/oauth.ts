// Autorización OAuth de solo lectura.
// Contiene la única petición POST de la app: pedir o renovar el acceso en TOKEN_URL.
// Esa dirección es la de autenticación y no da acceso a los datos del plan.

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

import { tr } from '../language.ts';
import type { YnabConfig } from '../config.ts';
import { VisibleError } from '../errors.ts';

const AUTHORIZE_URL = 'https://app.ynab.com/oauth/authorize';
const TOKEN_URL = 'https://app.ynab.com/oauth/token';
const READ_ONLY = 'read-only';
const LOGIN_TTL_MS = 10 * 60_000;
const RENEW_MARGIN_MS = 5 * 60_000;
const TIMEOUT_MS = 30_000;

interface StoredToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

interface PendingLogin {
  state: string;
  verifier: string;
  expiresAt: number;
}

export class YnabAuth {
  readonly #config: YnabConfig;
  readonly #tokenFile: string;
  readonly #request: typeof fetch;
  #token: StoredToken | null;
  #pending: PendingLogin | null = null;
  #renewal: Promise<string> | null = null;

  constructor(config: YnabConfig, tokenFile: string, request: typeof fetch = fetch) {
    this.#config = config;
    this.#tokenFile = tokenFile;
    this.#request = request;
    this.#token = existsSync(tokenFile)
      ? (JSON.parse(readFileSync(tokenFile, 'utf8')) as StoredToken)
      : null;
  }

  get connected(): boolean {
    return this.#token !== null;
  }

  // Dirección de YNAB en la que el usuario autoriza el acceso de solo lectura.
  startLogin(): string {
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    this.#pending = { state, verifier, expiresAt: Date.now() + LOGIN_TTL_MS };

    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set('client_id', this.#config.clientId);
    url.searchParams.set('redirect_uri', this.#config.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', READ_ONLY);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  async finishLogin(code: string, state: string): Promise<void> {
    const pending = this.#pending;
    if (pending === null || pending.state !== state || pending.expiresAt < Date.now()) {
      throw new VisibleError(tr('La autorización ha caducado o no se inició desde esta app. Vuelve a intentarlo.', 'The authorization has expired or was not started from this app. Try again.'));
    }
    this.#pending = null;
    await this.#requestToken({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.#config.redirectUri,
      code_verifier: pending.verifier,
    });
  }

  async accessToken(): Promise<string> {
    const token = this.#token;
    if (token === null) throw new VisibleError(tr('La app no está conectada a YNAB.', 'The app is not connected to YNAB.'));
    if (token.expiresAt - RENEW_MARGIN_MS > Date.now()) return token.accessToken;

    // Una sola renovación a la vez: el código de renovación puede ser de un solo uso.
    this.#renewal ??= this.#requestToken({
      grant_type: 'refresh_token',
      refresh_token: token.refreshToken,
    }).finally(() => {
      this.#renewal = null;
    });
    return this.#renewal;
  }

  async #requestToken(grant: Record<string, string>): Promise<string> {
    const request = this.#request;
    const response = await request(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        ...grant,
        client_id: this.#config.clientId,
        client_secret: this.#config.clientSecret,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    if (!response.ok) {
      if (grant.grant_type === 'refresh_token' && body.error === 'invalid_grant') {
        this.#forget();
        throw new VisibleError(tr('YNAB ya no acepta el acceso guardado. Hay que volver a autorizar la app.', 'YNAB no longer accepts the saved access. The app has to be authorized again.'));
      }
      throw new VisibleError(tr(`YNAB rechazó la autorización (${response.status}).`, `YNAB rejected the authorization (${response.status}).`));
    }

    // Requisito principal: sin confirmación explícita de solo lectura, el acceso se descarta.
    if (body.scope !== READ_ONLY) {
      this.#forget();
      throw new VisibleError(tr('YNAB no ha confirmado que el acceso sea de solo lectura, así que se ha descartado.', 'YNAB did not confirm that the access is read-only, so it was discarded.'));
    }

    const refreshToken = body.refresh_token ?? this.#token?.refreshToken;
    if (
      typeof body.access_token !== 'string' ||
      typeof refreshToken !== 'string' ||
      typeof body.expires_in !== 'number'
    ) {
      throw new VisibleError(tr('YNAB devolvió una autorización incompleta.', 'YNAB returned an incomplete authorization.'));
    }
    this.#save({
      accessToken: body.access_token,
      refreshToken,
      expiresAt: Date.now() + body.expires_in * 1000,
    });
    return body.access_token;
  }

  #save(token: StoredToken): void {
    const temporary = `${this.#tokenFile}.tmp`;
    writeFileSync(temporary, JSON.stringify(token), { mode: 0o600 });
    renameSync(temporary, this.#tokenFile);
    this.#token = token;
  }

  #forget(): void {
    this.#token = null;
    rmSync(this.#tokenFile, { force: true });
  }
}
