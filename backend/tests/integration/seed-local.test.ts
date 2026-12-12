import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeed } from '../../../scripts/seed-local.js';
import { LocalAuthStore } from '../../src/infrastructure/local-auth.js';
import { createTestDatabase, type TestDatabase } from '../helpers/database.js';

describe('seed local', () => {
  let database: TestDatabase;
  const options = { cardTokenEncryptionKey: 'cd'.repeat(32) };
  const count = async (sql: string) =>
    Number((await database.pool.query(sql)).rows[0].n);

  beforeAll(async () => {
    database = await createTestDatabase();
    // Cada prueba parte de la base sembrada: no dependen del orden (--sequence.shuffle).
    await runSeed(database.pool, options);
  });
  afterAll(async () => {
    if (database) await database.cleanup();
  });

  it('es idempotente: ejecutarlo dos veces no duplica datos', async () => {
    await runSeed(database.pool, options);
    const tables = [
      'users',
      'restaurants',
      'locations',
      'loyalty_programs',
      'employee_locations',
      'customers',
      'memberships',
      'purchases',
      'rewards',
      'reward_vouchers',
    ];
    const before = new Map<string, number>();
    for (const t of tables)
      before.set(t, await count(`SELECT count(*)::int AS n FROM ${t}`));
    await runSeed(database.pool, options);
    for (const t of tables)
      expect(await count(`SELECT count(*)::int AS n FROM ${t}`), t).toBe(
        before.get(t),
      );
  });

  it('crea dueño, 2 sucursales, empleados vinculados y clientes coherentes', async () => {
    expect(await count('SELECT count(*)::int AS n FROM locations')).toBe(2);
    expect(
      await count(
        'SELECT count(DISTINCT location_id)::int AS n FROM employee_locations',
      ),
    ).toBe(2);
    expect(await count('SELECT count(*)::int AS n FROM customers')).toBe(3);
    expect(
      await count(
        "SELECT count(*)::int AS n FROM rewards WHERE status='available'",
      ),
    ).toBe(1);
    const stamps = await database.pool.query<{ phone: string; n: number }>(
      `SELECT cu.phone, coalesce(sum(l.stamp_delta),0)::int AS n FROM customers cu
       JOIN memberships m ON m.user_id=cu.id
       LEFT JOIN loyalty_ledger_entries l ON l.membership_id=m.id
       GROUP BY cu.phone ORDER BY cu.phone`,
    );
    expect(stamps.rows.map((r) => r.n)).toEqual([0, 3, 5]);
  });

  it('los empleados y el admin entran directo con la contraseña conocida', async () => {
    const auth = new LocalAuthStore(database.pool);
    for (const [email, password] of [
      ['admin@demo.local', 'Admin123!'],
      ['empleado.centro@demo.local', 'Empleado123!'],
      ['empleado.norte@demo.local', 'Empleado123!'],
    ] as const) {
      const session = await auth.login(email, password);
      expect(session.user.must_change_password).toBe(false);
    }
  });
});
