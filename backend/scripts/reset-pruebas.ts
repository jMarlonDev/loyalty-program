import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from 'dotenv';
import { Client, type ClientBase } from 'pg';
import { databaseConnection } from '../src/infrastructure/database-connection.js';

/**
 * RESET-PRUEBAS: deja la base como recién instalada para una ronda de pruebas
 * manuales. Conserva solo las cuentas de administrador (con su contraseña), el
 * catálogo `roles` y el historial de migraciones; borra restaurantes,
 * programas, sucursales, empleados, clientes, tarjetas, sesiones y auditoría.
 *
 *   npm run db:reset-pruebas            muestra qué borraría (no cambia nada)
 *   npm run db:reset-pruebas -- --si    copia de seguridad en backups/ y borra
 *
 * Usa el DATABASE_URL del `.env` raíz, que hoy es la base de producción.
 */

/** Tablas que no se vacían: cuentas (se filtran aparte) y catálogo de roles. */
const KEPT_TABLES = new Set(['users', 'roles']);

export interface ResetPlan {
  tables: Record<string, number>;
  keep: { id: string; email: string | null }[];
  removeUsers: number;
}

async function publicTables(client: ClientBase): Promise<string[]> {
  return (
    await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1",
    )
  ).rows.map((row) => row.tablename);
}

/**
 * Administradores que se conservan: dueños (rol owner o `owner_user_id`). Si
 * ya no hay restaurantes (una limpieza anterior), las cuentas con contraseña
 * que no son empleados: los clientes no tienen contraseña y los empleados
 * siempre tienen su fila de rol employee mientras exista el restaurante.
 */
async function admins(client: ClientBase) {
  const owners = (
    await client.query<{ id: string; email: string | null }>(
      `SELECT DISTINCT u.id,u.email FROM users u
       WHERE u.password_hash IS NOT NULL AND (
         EXISTS (SELECT 1 FROM restaurants r WHERE r.owner_user_id=u.id)
         OR EXISTS (SELECT 1 FROM restaurant_employees e JOIN roles ro ON ro.id=e.role_id
                    WHERE e.user_id=u.id AND ro.rol_type='owner'))
       ORDER BY u.email`,
    )
  ).rows;
  if (owners.length) return owners;
  return (
    await client.query<{ id: string; email: string | null }>(
      `SELECT u.id,u.email FROM users u
       WHERE u.password_hash IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM restaurant_employees e JOIN roles ro ON ro.id=e.role_id
                         WHERE e.user_id=u.id AND ro.rol_type='employee')
       ORDER BY u.email`,
    )
  ).rows;
}

export async function planReset(client: ClientBase): Promise<ResetPlan> {
  const tables: Record<string, number> = {};
  for (const table of await publicTables(client))
    tables[table] = (
      await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM "${table}"`,
      )
    ).rows[0]?.n as number;
  const keep = await admins(client);
  return {
    tables,
    keep,
    removeUsers: (tables.users ?? 0) - keep.length,
  };
}

/** Copia de seguridad: todas las filas de todas las tablas públicas. */
export async function snapshot(client: ClientBase) {
  const backup: Record<string, unknown[]> = {};
  for (const table of await publicTables(client))
    backup[table] = (await client.query(`SELECT * FROM "${table}"`)).rows;
  return backup;
}

/** Borra todo menos los administradores y `roles`, en una sola transacción. */
export async function resetTestData(client: ClientBase) {
  await client.query('BEGIN');
  try {
    const keep = await admins(client);
    if (!keep.length)
      throw new Error(
        'No hay ninguna cuenta de administrador con contraseña: no se borra nada.',
      );
    const wipe = (await publicTables(client)).filter(
      (table) => !KEPT_TABLES.has(table),
    );
    // Sin CASCADE: si una tabla nueva apuntara a estas, falla y no borra nada.
    await client.query(`TRUNCATE ${wipe.map((t) => `"${t}"`).join(',')}`);
    const removed = await client.query(
      'DELETE FROM users WHERE NOT (id = ANY($1::uuid[]))',
      [keep.map((user) => user.id)],
    );
    const left = (
      await client.query<{ n: number; ok: boolean }>(
        'SELECT count(*)::int AS n, coalesce(bool_and(password_hash IS NOT NULL),false) AS ok FROM users',
      )
    ).rows[0];
    if (left?.n !== keep.length || !left.ok)
      throw new Error('Las cuentas de administrador no quedaron intactas.');
    await client.query('COMMIT');
    return {
      tables: wipe.length,
      usersRemoved: removed.rowCount ?? 0,
      kept: keep,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

function mask(email: string | null) {
  if (!email) return '(sin correo)';
  const [name = '', domain = ''] = email.split('@');
  return `${name.slice(0, 2)}***@${domain}`;
}

async function main() {
  config({
    path: [
      fileURLToPath(new URL('../../.env', import.meta.url)),
      fileURLToPath(new URL('../.env', import.meta.url)),
    ],
    quiet: true,
  });
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error('Falta DATABASE_URL.');
  const host = new URL(url).hostname;
  const confirmed = process.argv.includes('--si');
  const client = new Client({
    ...databaseConnection(url),
    connectionTimeoutMillis: 15000,
  });
  await client.connect();
  try {
    const plan = await planReset(client);
    const rows = Object.entries(plan.tables)
      .filter(([table, n]) => n > 0 && !KEPT_TABLES.has(table))
      .map(([table, n]) => `${table}=${n}`);
    console.info(`Base: ${host}`);
    console.info(
      `Se conservan (${plan.keep.length}): ${plan.keep.map((user) => mask(user.email)).join(', ') || 'ninguna'} y roles.`,
    );
    console.info(
      `Se borrarían: ${rows.join('  ') || 'nada'}${plan.removeUsers ? `  users=${plan.removeUsers}` : ''}`,
    );
    if (!confirmed) {
      console.info(
        'Sin cambios. Para borrar: npm run db:reset-pruebas -- --si',
      );
      return;
    }
    const folder = fileURLToPath(new URL('../../backups/', import.meta.url));
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const file = `${folder}reset-${host}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    writeFileSync(file, JSON.stringify(await snapshot(client)), {
      mode: 0o600,
    });
    console.info(`Copia de seguridad: ${file}`);
    const result = await resetTestData(client);
    console.info(
      `Listo: ${result.tables} tablas vaciadas, ${result.usersRemoved} cuentas borradas. Quedan ${result.kept.length} admin(s).`,
    );
  } finally {
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((error: Error) => {
    console.error(`No se pudo limpiar la base: ${error.message}`);
    process.exitCode = 1;
  });
