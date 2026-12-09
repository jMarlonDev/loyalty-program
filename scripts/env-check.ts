import { config } from 'dotenv';
import { poolSize } from '../backend/src/infrastructure/database-connection.js';
import { isPublicOrigin } from '../src/lib/public-origin';
import { loadRuntimeConfig } from '../src/server/config';

config({ path: ['.env', 'backend/.env'], quiet: true });
const supabaseAuth = process.env.AUTH_PROVIDER?.trim() === 'supabase';
const required = [
  'DATABASE_URL',
  'CARD_TOKEN_ENCRYPTION_KEY',
  // AUTH-LOCAL-001: con cuentas locales Supabase es solo la base de datos.
  ...(supabaseAuth ? ['SUPABASE_URL'] : []),
];
const missing = required.filter((name) => !process.env[name]?.trim());
if (
  supabaseAuth &&
  !(
    process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY
  )?.trim()
)
  missing.push('SUPABASE_PUBLISHABLE_KEY');
if (
  !['PUBLIC_URL', 'APP_ORIGIN', 'RENDER_EXTERNAL_URL'].some((name) =>
    process.env[name]?.trim(),
  )
)
  missing.push('APP_ORIGIN');
if (missing.length) {
  console.error(
    `Faltan variables: ${missing.join(', ')}. Consulta .env.example.`,
  );
  process.exitCode = 1;
} else {
  try {
    const settings = loadRuntimeConfig({
      ...process.env,
      NODE_ENV: process.argv.includes('--public')
        ? 'production'
        : (process.env.NODE_ENV ?? 'development'),
    });
    poolSize(process.env.DB_POOL_MAX);
    if (process.argv.includes('--public') && !isPublicOrigin(settings.origin))
      throw new Error(
        'APP_ORIGIN debe ser una dirección pública HTTPS para compartir enlaces con celulares. localhost solo funciona en este computador.',
      );
    console.info(
      `Configuración válida para ${settings.origin}. No se comprobó la conexión a PostgreSQL.`,
    );
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : 'Configuración inválida.',
    );
    process.exitCode = 1;
  }
}
