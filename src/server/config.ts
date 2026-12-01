import { loadConfig } from '../../backend/src/config';
import { parseAppOrigin } from '../lib/public-origin';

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
