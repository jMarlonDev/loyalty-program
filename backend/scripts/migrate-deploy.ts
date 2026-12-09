import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from 'dotenv';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { databaseConnection } from '../src/infrastructure/database-connection.js';

/**
 * Migraciones del despliegue (Render). Usa el mismo historial que
 * `npm run migrate` (drizzle.__drizzle_migrations), aplica todo en una sola
 * transacción y no permite dos despliegues a la vez.
 *
 *   npm run migrate:deploy              aplica lo pendiente
 *   npm run migrate:deploy -- --check   solo lee y muestra lo pendiente
 */
const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));
const LOCK = 7_205_119;

export async function pendingMigrations(client: Client): Promise<number> {
  const files = readMigrationFiles({ migrationsFolder });
  const history = await client.query<{ present: string | null }>(
    "SELECT to_regclass('drizzle.__drizzle_migrations')::text AS present",
  );
  if (!history.rows[0]?.present) return files.length;
  const last = await client.query<{ created_at: string }>(
    'SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1',
  );
  const applied = Number(last.rows[0]?.created_at ?? 0);
  return files.filter((file) => file.folderMillis > applied).length;
}

export async function deployMigrations(
  databaseUrl: string,
  options: { check?: boolean } = {},
): Promise<{ pending: number; applied: number }> {
  const client = new Client({
    ...databaseConnection(databaseUrl),
    connectionTimeoutMillis: 15000,
  });
  await client.connect();
  try {
    if (options.check)
      return { pending: await pendingMigrations(client), applied: 0 };
    await client.query('SELECT pg_advisory_lock($1)', [LOCK]);
    const pending = await pendingMigrations(client);
    if (pending > 0) await migrate(drizzle(client), { migrationsFolder });
    return { pending: 0, applied: pending };
  } finally {
    // Cerrar la sesión también libera el bloqueo.
    await client.end();
  }
}

async function main() {
  if (process.env.IS_PULL_REQUEST === 'true') {
    console.info('Vista previa de un PR: no se migra la base de datos.');
    return;
  }
  config({
    path: [
      fileURLToPath(new URL('../../.env', import.meta.url)),
      fileURLToPath(new URL('../.env', import.meta.url)),
    ],
    quiet: true,
  });
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error('Falta DATABASE_URL.');
  const check = process.argv.includes('--check');
  const host = new URL(url).hostname;
  const result = await deployMigrations(url, { check });
  console.info(
    check
      ? `${host}: ${result.pending} migraciones pendientes.`
      : `${host}: ${result.applied} migraciones aplicadas.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((error: NodeJS.ErrnoException) => {
    console.error(`No se pudo migrar: ${error.message}`);
    if (['ENETUNREACH', 'ENOTFOUND', 'ETIMEDOUT'].includes(error.code ?? ''))
      console.error(
        'Render no llega a la conexión directa de Supabase (IPv6). Usa la URL de «Session pooler», puerto 5432.',
      );
    process.exitCode = 1;
  });
