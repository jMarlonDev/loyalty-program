import { X509Certificate } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import {
  databaseConnection,
  poolSize,
} from '../../src/infrastructure/database-connection.js';

const pooler =
  'postgresql://postgres.ref:secret@aws-0-us-east-1.pooler.supabase.com';

describe('conexión a PostgreSQL', () => {
  it('exige TLS verificado con la CA de Supabase', () => {
    const connection = databaseConnection(`${pooler}:5432/postgres`);
    expect(connection.ssl).toMatchObject({ rejectUnauthorized: true });
    const certificate = new X509Certificate(connection.ssl?.ca ?? '');
    expect(certificate.subject).toContain('Supabase Root 2021 CA');
  });
  it('un sslmode en la URL no puede rebajar la verificación', () => {
    const connection = databaseConnection(
      `${pooler}:5432/postgres?sslmode=no-verify&application_name=x`,
    );
    expect(connection.connectionString).not.toContain('sslmode');
    expect(connection.connectionString).toContain('application_name=x');
    expect(connection.ssl?.rejectUnauthorized).toBe(true);
  });
  it('no altera una base local', () => {
    const url = 'postgresql://loyalty:local@localhost:5433/loyalty';
    expect(databaseConnection(url)).toEqual({ connectionString: url });
  });
  it('limita el tamaño del pool a valores válidos', () => {
    expect(poolSize(undefined)).toBe(10);
    expect(poolSize('6')).toBe(6);
    // LISTEN ocupa una conexión: con una sola, la aplicación se bloquearía.
    for (const value of ['1', '0', '-3', 'x', '1000'])
      expect(() => poolSize(value)).toThrow('DB_POOL_MAX');
  });
  it('rechaza el pooler en modo transacción, que rompe LISTEN', () => {
    expect(() =>
      loadConfig({
        DATABASE_URL: `${pooler}:6543/postgres`,
        CARD_TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
      }),
    ).toThrow('5432');
  });
});
