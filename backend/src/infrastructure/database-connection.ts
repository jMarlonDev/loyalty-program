import { SUPABASE_ROOT_CA } from './supabase-ca.js';

export interface DatabaseConnection {
  connectionString: string;
  ssl?: { ca: string; rejectUnauthorized: true };
}

export function isSupabaseHost(host: string): boolean {
  return /\.supabase\.(?:co|com)$/i.test(host);
}

/**
 * Con Supabase la conexión sale a Internet: siempre TLS verificado contra su CA,
 * diga lo que diga la URL. Las demás bases (local, pruebas) no cambian.
 */
export function databaseConnection(databaseUrl: string): DatabaseConnection {
  const url = new URL(databaseUrl);
  if (!isSupabaseHost(url.hostname)) return { connectionString: databaseUrl };
  // `pg` da prioridad a estos parámetros sobre la opción `ssl`.
  for (const name of [
    'ssl',
    'sslmode',
    'sslrootcert',
    'sslcert',
    'sslkey',
    'uselibpqcompat',
  ])
    url.searchParams.delete(name);
  return {
    connectionString: url.href,
    ssl: { ca: SUPABASE_ROOT_CA, rejectUnauthorized: true },
  };
}

/** LISTEN ocupa una conexión fija; por eso el mínimo es 2. */
export function poolSize(value: string | undefined): number {
  if (!value?.trim()) return 10;
  const size = Number(value);
  if (!Number.isInteger(size) || size < 2 || size > 100)
    throw new Error('Invalid configuration: DB_POOL_MAX (entre 2 y 100)');
  return size;
}
