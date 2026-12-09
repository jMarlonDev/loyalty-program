import { loadConfig } from '../../backend/src/config';
import { parseAppOrigin } from '../lib/public-origin';

/**
 * El entorno llega como argumento: un `process.env.NODE_ENV` literal lo fija el
 * empaquetador en «production» y `npm run local` no podría servir por HTTP en
 * la red local.
 */
export function isDevelopment(env: NodeJS.ProcessEnv) {
  return env.NODE_ENV === 'development';
}

export function readAppOrigin(env: NodeJS.ProcessEnv) {
  // D-08: PUBLIC_URL (p. ej. la URL HTTPS de mkcert o del túnel) tiene prioridad.
  const value = env.PUBLIC_URL?.trim() ? env.PUBLIC_URL : env.APP_ORIGIN;
  return parseAppOrigin(value, {
    allowPrivateHttp: env.NODE_ENV === 'development',
  });
}

export function loadRuntimeConfig(env: NodeJS.ProcessEnv) {
  const origin = readAppOrigin(env);
  return { ...loadConfig(env), origin };
}
