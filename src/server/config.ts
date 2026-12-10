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
  // RENDER_EXTERNAL_URL la define Render (https://<servicio>.onrender.com).
  const value = [env.PUBLIC_URL, env.APP_ORIGIN, env.RENDER_EXTERNAL_URL].find(
    (candidate) => candidate?.trim(),
  );
  return parseAppOrigin(value, {
    allowPrivateHttp: env.NODE_ENV === 'development',
  });
}

export function loadRuntimeConfig(env: NodeJS.ProcessEnv) {
  const origin = readAppOrigin(env);
  return { ...loadConfig(env), origin };
}

/**
 * D-06: espera entre sellos en minutos, o undefined para usar la de cada
 * programa (4 h). Un valor inválido se ignora: ante la duda, la espera real.
 *
 * TEST_STAMP_COOLDOWN_SECONDS sirve también en producción, para revisar premios
 * en el hosting. Afecta a todos los restaurantes: quitarla al terminar.
 */
export function stampCooldownOverride(
  env: NodeJS.ProcessEnv,
): number | undefined {
  const integer = (name: string, min: number, max: number) => {
    const value = env[name]?.trim();
    if (!value) return undefined;
    const number = Number(value);
    if (Number.isInteger(number) && number >= min && number <= max)
      return number;
    console.error(`Ignoring invalid ${name}`);
    return undefined;
  };
  const seconds = integer('TEST_STAMP_COOLDOWN_SECONDS', 1, 3600);
  if (seconds !== undefined) {
    console.warn(
      `MODO DE PRUEBA: espera entre sellos de ${seconds} s en todos los programas. Quita TEST_STAMP_COOLDOWN_SECONDS al terminar.`,
    );
    return seconds / 60;
  }
  return isDevelopment(env)
    ? integer('STAMP_COOLDOWN_MINUTES', 0, 10080)
    : undefined;
}
