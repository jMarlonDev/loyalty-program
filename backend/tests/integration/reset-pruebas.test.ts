import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../../scripts/seed-local.js';
import {
  planReset,
  resetTestData,
  snapshot,
} from '../../scripts/reset-pruebas.js';
import { createTestDatabase, type TestDatabase } from '../helpers/database.js';

describe('RESET-PRUEBAS: limpiar la base para una ronda de pruebas', () => {
  let database: TestDatabase;
  const count = async (sql: string) =>
    Number((await database.pool.query(sql)).rows[0].n);

  beforeAll(async () => {
    database = await createTestDatabase();
  });
  afterAll(async () => {
    if (database) await database.cleanup();
  });

  it('conserva solo al admin con su contraseña y roles; vacía todo lo demás', async () => {
    await runSeed(database.pool, { cardTokenEncryptionKey: 'cd'.repeat(32) });
    const client = await database.pool.connect();
    try {
      const plan = await planReset(client);
      expect(plan.keep).toHaveLength(1);
      expect(plan.removeUsers).toBeGreaterThan(0);
      const admin = plan.keep[0];
      const backup = await snapshot(client);
      expect(backup.loyalty_programs?.length).toBeGreaterThan(0);

      const result = await resetTestData(client);
      expect(result.kept.map((user) => user.id)).toEqual([admin?.id]);
      const left = await database.pool.query(
        'SELECT id,password_hash IS NOT NULL AS has_password FROM users',
      );
      expect(left.rows).toEqual([{ id: admin?.id, has_password: true }]);
      expect(await count('SELECT count(*)::int AS n FROM roles')).toBe(2);
      for (const table of [
        'restaurants',
        'loyalty_programs',
        'locations',
        'restaurant_employees',
        'customers',
        'memberships',
        'loyalty_cards',
        'purchases',
        'rewards',
        'staff_sessions',
        'audit_events',
      ])
        expect(
          await count(`SELECT count(*)::int AS n FROM ${table}`),
          table,
        ).toBe(0);

      // Una segunda limpieza (ya sin restaurante) reconoce al mismo admin.
      const again = await resetTestData(client);
      expect(again.kept.map((user) => user.id)).toEqual([admin?.id]);
      expect(again.usersRemoved).toBe(0);
    } finally {
      client.release();
    }
  });

  it('sin ninguna cuenta de admin no borra nada', async () => {
    const client = await database.pool.connect();
    try {
      // No depende del orden: parte de lo que haya y quita todas las contraseñas.
      await client.query('UPDATE users SET password_hash=NULL');
      await client.query(
        "INSERT INTO users(id,full_name,phone,status,created_at,updated_at) VALUES(gen_random_uuid(),'Cliente','+573009998877','active',now(),now())",
      );
      const users = await count('SELECT count(*)::int AS n FROM users');
      await expect(resetTestData(client)).rejects.toThrow(
        /No hay ninguna cuenta de administrador/,
      );
      expect(await count('SELECT count(*)::int AS n FROM users')).toBe(users);
    } finally {
      client.release();
    }
  });
});
