import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { deployMigrations } from '../../scripts/migrate-deploy.js';
import { createTestDatabase, type TestDatabase } from '../helpers/database.js';

const total = JSON.parse(
  readFileSync(
    new URL('../../drizzle/meta/_journal.json', import.meta.url),
    'utf8',
  ),
).entries.length as number;

let database: TestDatabase | undefined;
afterEach(() => database?.cleanup());

describe('migración del despliegue', () => {
  it('aplica todo una sola vez aunque coincidan dos despliegues', async () => {
    database = await createTestDatabase({ migrate: false });
    const url = database.pool.options.connectionString ?? '';
    expect(await deployMigrations(url, { check: true })).toEqual({
      pending: total,
      applied: 0,
    });
    const results = await Promise.all([
      deployMigrations(url),
      deployMigrations(url),
    ]);
    expect(results.map((item) => item.applied).sort((a, b) => a - b)).toEqual([
      0,
      total,
    ]);
    const { rows } = await database.pool.query(
      'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations',
    );
    expect(rows[0].n).toBe(total);
  });
  it('reconoce el historial de npm run migrate', async () => {
    database = await createTestDatabase();
    const url = database.pool.options.connectionString ?? '';
    expect(await deployMigrations(url)).toEqual({ pending: 0, applied: 0 });
  });
});
