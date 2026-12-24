import { languageOf, tr } from './language.ts';

export interface YnabConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  planId: string | null;
}

export interface Config {
  // Por defecto solo se puede abrir desde el propio equipo. En Docker se cambia a 0.0.0.0.
  host: string;
  port: number;
  dataDir: string;
  webDir: string;
  allowedHosts: string[];
  // Sustituye a la moneda del plan. null: se usa la del plan (IDI-4).
  currency: string | null;
  // null: modo de demostración, con datos ficticios y sin conexión a YNAB.
  ynab: YnabConfig | null;
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env): Config {
  const mode = env.APP_MODE || 'demo';
  if (mode !== 'demo' && mode !== 'ynab') throw new Error(tr('APP_MODE debe ser "demo" o "ynab"', 'APP_MODE must be "demo" or "ynab"'));

  if (languageOf(env.APP_LANGUAGE) === null) throw new Error('APP_LANGUAGE must be "en" or "es"');

  const currency = env.APP_CURRENCY?.trim().toUpperCase() || null;
  if (currency !== null && !Intl.supportedValuesOf('currency').includes(currency)) {
    throw new Error(tr('APP_CURRENCY debe ser un código de moneda, como EUR o USD', 'APP_CURRENCY must be a currency code, such as EUR or USD'));
  }

  const port = Number(env.PORT || '8080');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(tr('PORT no es un puerto válido', 'PORT is not a valid port'));

  const allowedHosts = (env.ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host !== '');

  if (mode === 'ynab' && allowedHosts.length === 0) {
    throw new Error(tr('Falta ALLOWED_HOSTS: la dirección con la que se abre la app, por ejemplo 192.168.1.50:8080', 'ALLOWED_HOSTS is missing: the address you open the app with, for example 192.168.1.50:8080'));
  }

  return {
    host: env.HOST || '127.0.0.1',
    port,
    dataDir: env.DATA_DIR || './data',
    webDir: env.WEB_DIR || './web',
    allowedHosts,
    currency,
    ynab:
      mode === 'demo'
        ? null
        : {
            clientId: required(env, 'YNAB_CLIENT_ID'),
            clientSecret: required(env, 'YNAB_CLIENT_SECRET'),
            redirectUri: required(env, 'YNAB_REDIRECT_URI'),
            planId: env.YNAB_PLAN_ID?.toLowerCase() || null,
          },
  };
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(tr(`Falta la variable ${name}`, `The variable ${name} is missing`));
  return value;
}
