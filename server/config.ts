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
  // null: modo de demostración, con datos ficticios y sin conexión a YNAB.
  ynab: YnabConfig | null;
}

type Env = Record<string, string | undefined>;

export function loadConfig(env: Env): Config {
  const mode = env.APP_MODE || 'demo';
  if (mode !== 'demo' && mode !== 'ynab') throw new Error('APP_MODE debe ser "demo" o "ynab"');

  const port = Number(env.PORT || '8080');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT no es un puerto válido');

  const allowedHosts = (env.ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host !== '');

  if (mode === 'ynab' && allowedHosts.length === 0) {
    throw new Error('Falta ALLOWED_HOSTS: la dirección con la que se abre la app, por ejemplo 192.168.1.50:8080');
  }

  return {
    host: env.HOST || '127.0.0.1',
    port,
    dataDir: env.DATA_DIR || './data',
    webDir: env.WEB_DIR || './web',
    allowedHosts,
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
  if (!value) throw new Error(`Falta la variable ${name}`);
  return value;
}
