import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createStaffService,
  type StaffAction,
} from '../../src/application/staff.js';
import type { VerifiedIdentity } from '../../src/domain/identity.js';
import { PgStaffRepository } from '../../src/infrastructure/staff-repository.js';
import { createTestDatabase, type TestDatabase } from '../helpers/database.js';

let database: TestDatabase;
let date = new Date('2026-10-18T12:00:00Z');
beforeEach(() => {
  date = new Date('2026-10-18T12:00:00Z');
});
let service: ReturnType<typeof createStaffService>;
beforeAll(async () => {
  database = await createTestDatabase();
  service = createStaffService(
    new PgStaffRepository(database.pool, {
      tokenEncryptionKey: 'ab'.repeat(32),
      now: () => date,
    }),
  );
});
afterAll(async () => {
  await database?.cleanup();
});

async function actor(): Promise<VerifiedIdentity> {
  const id = randomUUID();
  const identity = { id, email: `${id}@example.test`, emailVerified: true };
  await database.pool.query(
    `INSERT INTO users(id,full_name,email,status,created_at,updated_at)
    VALUES($1,'Test User',$2,'active',now(),now())`,
    [id, identity.email],
  );
  return identity;
}
async function fixture() {
  const owner = await actor();
  const admin = await actor();
  const employee = await actor();
  const restaurantId = randomUUID();
  await database.pool.query(
    `INSERT INTO restaurants(id,name,status,created_at,updated_at)
    VALUES($1,'Restaurant','active',now(),now())`,
    [restaurantId],
  );
  const employeeIds: string[] = [];
  for (const [identity, role] of [
    [owner, 'owner'],
    [admin, 'admin'],
    [employee, 'employee'],
  ] as const) {
    const roleId = (
      await database.pool.query(
        `INSERT INTO roles(id,rol_type,created_at) VALUES($1,$2,now())
      ON CONFLICT(rol_type) DO UPDATE SET rol_type=EXCLUDED.rol_type RETURNING id`,
        [randomUUID(), role],
      )
    ).rows[0].id;
    const id = randomUUID();
    employeeIds.push(id);
    await database.pool.query(
      `INSERT INTO restaurant_employees(id,user_id,restaurant_id,role_id,status,joined_at,created_at,updated_at)
      VALUES($1,$2,$3,$4,'active',now(),now(),now())`,
      [id, identity.id, restaurantId, roleId],
    );
  }
  return { owner, admin, employee, restaurantId, employeeIds };
}
function execute(
  who: VerifiedIdentity,
  action: StaffAction,
  input: unknown,
  restaurantId?: string,
  targetId?: string,
  key = randomUUID(),
) {
  return service.execute({
    actor: who,
    action,
    input,
    key,
    requestId: 'staff-tests',
    ...(restaurantId ? { restaurantId } : {}),
    ...(targetId ? { targetId } : {}),
  });
}

describe('STAFF-001 PostgreSQL transactions and permissions', () => {
  it('ROLE-001 AC-001 blocks employee-only restaurant selfservice without effects', async () => {
    const f = await fixture();
    const before = (
      await database.pool.query('SELECT id FROM restaurants ORDER BY id')
    ).rows;
    await expect(
      execute(f.employee, 'restaurant.create', { name: 'Forbidden' }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(
      (await database.pool.query('SELECT id FROM restaurants ORDER BY id'))
        .rows,
    ).toEqual(before);
    for (const table of ['audit_events', 'idempotency_records']) {
      expect(
        (
          await database.pool.query(
            `SELECT id FROM ${table} WHERE actor_id=$1`,
            [f.employee.id],
          )
        ).rowCount,
      ).toBe(0);
    }
  });

  it('ROLE-001 AC-004 permits selfservice for mixed-role identity without granting another tenant access', async () => {
    const f = await fixture();
    const other = await fixture();
    await database.pool.query(
      'UPDATE restaurant_employees SET user_id=$1 WHERE id=$2',
      [f.employee.id, other.employeeIds[1]],
    );
    const result = await execute(f.employee, 'restaurant.create', {
      name: 'New own business',
    });
    expect(result.data).toMatchObject({ name: 'New own business' });
    expect(
      (
        await database.pool.query(
          'SELECT name FROM locations WHERE restaurant_id=$1',
          [(result.data as { id: string }).id],
        )
      ).rows,
    ).toEqual([{ name: 'Sucursal principal' }]);
    await expect(
      execute(
        f.employee,
        'location.create',
        { name: 'No', address: 'A', city: 'C', department: 'D' },
        f.restaurantId,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (
        await database.pool.query(
          'SELECT id FROM locations WHERE restaurant_id=$1',
          [f.restaurantId],
        )
      ).rowCount,
    ).toBe(0);
  });

  it('ROLE-001 AC-002 Admin manages Admin/Employee and invitations while protecting Owner', async () => {
    const f = await fixture();
    await execute(
      f.admin,
      'employee.update',
      { role: 'admin' },
      f.restaurantId,
      f.employeeIds[2],
    );
    expect(
      (
        await database.pool.query(
          'SELECT r.rol_type FROM restaurant_employees e JOIN roles r ON r.id=e.role_id WHERE e.id=$1',
          [f.employeeIds[2]],
        )
      ).rows[0].rol_type,
    ).toBe('admin');
    await execute(
      f.admin,
      'employee.update',
      { role: 'employee', status: 'suspended' },
      f.restaurantId,
      f.employeeIds[2],
    );
    expect(
      (
        await database.pool.query(
          'SELECT status FROM restaurant_employees WHERE id=$1',
          [f.employeeIds[2]],
        )
      ).rows[0].status,
    ).toBe('suspended');
    const receiver = await actor();
    const invitation = (
      await execute(
        f.admin,
        'invitation.create',
        { email: receiver.email, role: 'admin' },
        f.restaurantId,
      )
    ).data as { id: string; token: string };
    await execute(receiver, 'invitation.accept', { token: invitation.token });
    expect(
      (await service.query({ actor: receiver, collection: 'restaurants' }))
        .data,
    ).toEqual([expect.objectContaining({ actor_role: 'admin' })]);
    const revocable = (
      await execute(
        f.admin,
        'invitation.create',
        { email: (await actor()).email, role: 'admin' },
        f.restaurantId,
      )
    ).data as { id: string };
    await execute(
      f.admin,
      'invitation.revoke',
      {},
      f.restaurantId,
      revocable.id,
    );
    expect(
      (
        await database.pool.query(
          'SELECT status FROM invitations WHERE id=$1',
          [revocable.id],
        )
      ).rows[0].status,
    ).toBe('revoked');
    await expect(
      execute(
        f.admin,
        'employee.update',
        { status: 'disabled' },
        f.restaurantId,
        f.employeeIds[0],
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('STACK-001 AC-009 identifies staff in an admin-only tenant-scoped directory', async () => {
    const f = await fixture();
    for (const who of [f.owner, f.admin]) {
      const result = await service.query({
        actor: who,
        collection: 'employees',
        restaurantId: f.restaurantId,
      });
      expect(result.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            user_id: f.employee.id,
            full_name: 'Test User',
            email: f.employee.email,
            role: 'employee',
          }),
          expect.objectContaining({
            user_id: f.owner.id,
            full_name: 'Test User',
            email: f.owner.email,
            role: 'owner',
          }),
        ]),
      );
    }
    await expect(
      service.query({
        actor: f.employee,
        collection: 'employees',
        restaurantId: f.restaurantId,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.query({
        actor: await actor(),
        collection: 'employees',
        restaurantId: f.restaurantId,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it.each(['owner', 'admin', 'employee'] as const)(
    'ROLE-001 AC-007 exposes the verified %s role consistently in singular and list responses',
    async (role) => {
      const f = await fixture();
      const identity = f[role];
      const detail = await service.query({
        actor: identity,
        collection: 'restaurant',
        restaurantId: f.restaurantId,
      });
      const listed = await service.query({
        actor: identity,
        collection: 'restaurants',
      });
      expect(detail.data).toMatchObject({
        id: f.restaurantId,
        actor_role: role,
      });
      expect(listed.data).toEqual([
        expect.objectContaining({ id: f.restaurantId, actor_role: role }),
      ]);
      const other = await fixture();
      await expect(
        service.query({
          actor: identity,
          collection: 'restaurant',
          restaurantId: other.restaurantId,
        }),
      ).rejects.toMatchObject({ status: 404 });
      await database.pool.query(
        'UPDATE restaurant_employees SET user_id=$1 WHERE id=$2',
        [identity.id, other.employeeIds[2]],
      );
      expect(
        (
          await service.query({
            actor: identity,
            collection: 'restaurant',
            restaurantId: other.restaurantId,
          })
        ).data,
      ).toMatchObject({ id: other.restaurantId, actor_role: 'employee' });
      expect(
        (
          await service.query({
            actor: identity,
            collection: 'restaurant',
            restaurantId: f.restaurantId,
          })
        ).data,
      ).toMatchObject({ id: f.restaurantId, actor_role: role });
    },
  );

  it('STACK-001 AC-007 exposes only the authenticated active restaurant role', async () => {
    const f = await fixture();
    for (const [identity, role] of [
      [f.owner, 'owner'],
      [f.admin, 'admin'],
      [f.employee, 'employee'],
    ] as const) {
      const result = await service.query({
        actor: identity,
        collection: 'restaurants',
      });
      expect(result.data).toEqual([
        expect.objectContaining({ id: f.restaurantId, actor_role: role }),
      ]);
    }
    const outsider = await actor();
    expect(
      (await service.query({ actor: outsider, collection: 'restaurants' }))
        .data,
    ).toEqual([]);
    await database.pool.query(
      "UPDATE restaurant_employees SET status='disabled' WHERE user_id=$1",
      [f.employee.id],
    );
    expect(
      (await service.query({ actor: f.employee, collection: 'restaurants' }))
        .data,
    ).toEqual([]);
  });

  it('AC-007 revierte aceptación completa si falla auditoría y permite reintento con la misma clave', async () => {
    const f = await fixture();
    const receiver = await actor();
    const invitation = (
      await execute(
        f.owner,
        'invitation.create',
        {
          email: receiver.email,
          role: 'employee',
        },
        f.restaurantId,
      )
    ).data as { id: string; token: string };
    const key = randomUUID();
    // Fault injection in the isolated database, after membership/invitation writes.
    await database.pool.query(`ALTER TABLE audit_events ADD CONSTRAINT test_reject_acceptance
      CHECK (actor_id <> '${receiver.id}'::uuid) NOT VALID`);
    try {
      await expect(
        execute(
          receiver,
          'invitation.accept',
          { token: invitation.token },
          undefined,
          undefined,
          key,
        ),
      ).rejects.toMatchObject({ code: '23514' });
      expect(
        (
          await database.pool.query(
            'SELECT status,accepted_by FROM invitations WHERE id=$1',
            [invitation.id],
          )
        ).rows,
      ).toEqual([{ status: 'pending', accepted_by: null }]);
      for (const table of [
        'restaurant_employees',
        'audit_events',
        'idempotency_records',
      ]) {
        const column =
          table === 'restaurant_employees' ? 'user_id' : 'actor_id';
        expect(
          (
            await database.pool.query(
              `SELECT id FROM ${table} WHERE ${column}=$1`,
              [receiver.id],
            )
          ).rowCount,
        ).toBe(0);
      }
    } finally {
      await database.pool.query(
        'ALTER TABLE audit_events DROP CONSTRAINT test_reject_acceptance',
      );
    }
    const accepted = await execute(
      receiver,
      'invitation.accept',
      { token: invitation.token },
      undefined,
      undefined,
      key,
    );
    expect(accepted).toMatchObject({
      data: {
        user_id: receiver.id,
        restaurant_id: f.restaurantId,
        status: 'active',
      },
    });
    expect(
      (
        await database.pool.query(
          'SELECT action,request_id FROM audit_events WHERE actor_id=$1',
          [receiver.id],
        )
      ).rows,
    ).toEqual([{ action: 'invitation.accept', request_id: 'staff-tests' }]);
    expect(
      (
        await database.pool.query(
          'SELECT key FROM idempotency_records WHERE actor_id=$1',
          [receiver.id],
        )
      ).rows,
    ).toEqual([{ key }]);
  });

  it('AC-002 rechaza IDs de sucursal, empleado e invitación de otro restaurante sin efectos', async () => {
    const own = await fixture();
    const other = await fixture();
    const location = (
      await execute(
        other.owner,
        'location.create',
        {
          name: 'Foreign',
          address: 'Street',
          city: 'City',
          department: 'State',
        },
        other.restaurantId,
      )
    ).data as { id: string };
    const invitation = (
      await execute(
        other.owner,
        'invitation.create',
        {
          email: own.employee.email,
          role: 'employee',
        },
        other.restaurantId,
      )
    ).data as { id: string };
    for (const [action, input, target] of [
      ['location.update', { name: 'Forbidden' }, location.id],
      ['employee.update', { status: 'disabled' }, other.employeeIds[2]],
      ['invitation.revoke', {}, invitation.id],
    ] as const) {
      await expect(
        execute(own.owner, action, input, own.restaurantId, target),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    }
    expect(
      (
        await database.pool.query('SELECT name FROM locations WHERE id=$1', [
          location.id,
        ])
      ).rows,
    ).toEqual([{ name: 'Foreign' }]);
    expect(
      (
        await database.pool.query(
          'SELECT status FROM restaurant_employees WHERE id=$1',
          [other.employeeIds[2]],
        )
      ).rows,
    ).toEqual([{ status: 'active' }]);
    expect(
      (
        await database.pool.query(
          'SELECT status FROM invitations WHERE id=$1',
          [invitation.id],
        )
      ).rows,
    ).toEqual([{ status: 'pending' }]);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM audit_events WHERE actor_id=$1',
          [own.owner.id],
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM idempotency_records WHERE actor_id=$1',
          [own.owner.id],
        )
      ).rowCount,
    ).toBe(0);
  });

  it('AC-004 rechaza destinatario incorrecto y correo sin verificar sin consumir invitación', async () => {
    const f = await fixture();
    const receiver = await actor();
    const stranger = await actor();
    const invitation = (
      await execute(
        f.owner,
        'invitation.create',
        {
          email: receiver.email,
          role: 'employee',
        },
        f.restaurantId,
      )
    ).data as { id: string; token: string };
    for (const who of [stranger, { ...receiver, emailVerified: false }]) {
      await expect(
        execute(who, 'invitation.accept', { token: invitation.token }),
      ).rejects.toMatchObject({ status: 403 });
      expect(
        (
          await database.pool.query(
            'SELECT id FROM restaurant_employees WHERE user_id=$1',
            [who.id],
          )
        ).rowCount,
      ).toBe(0);
      expect(
        (
          await database.pool.query(
            'SELECT id FROM idempotency_records WHERE actor_id=$1',
            [who.id],
          )
        ).rowCount,
      ).toBe(0);
      expect(
        (
          await database.pool.query(
            'SELECT id FROM audit_events WHERE actor_id=$1',
            [who.id],
          )
        ).rowCount,
      ).toBe(0);
    }
    expect(
      (
        await database.pool.query(
          'SELECT status,accepted_by FROM invitations WHERE id=$1',
          [invitation.id],
        )
      ).rows,
    ).toEqual([{ status: 'pending', accepted_by: null }]);
    expect(
      await execute(receiver, 'invitation.accept', { token: invitation.token }),
    ).toMatchObject({ data: { user_id: receiver.id, status: 'active' } });
  });

  it('AC-007 concurrent acceptance does not duplicate staff and replay cannot reactivate disabled membership', async () => {
    const f = await fixture();
    const receiver = await actor();
    const invitation = await execute(
      f.owner,
      'invitation.create',
      { email: receiver.email, role: 'employee' },
      f.restaurantId,
    );
    const token = (invitation.data as { token: string }).token;
    const key = randomUUID();
    const responses = await Promise.all([
      execute(
        receiver,
        'invitation.accept',
        { token },
        undefined,
        undefined,
        key,
      ),
      execute(receiver, 'invitation.accept', { token }),
    ]);
    expect(responses[0]).toEqual(responses[1]);
    const employeeId = (responses[0].data as { id: string }).id;
    await execute(
      f.owner,
      'employee.update',
      { status: 'disabled' },
      f.restaurantId,
      employeeId,
    );
    await expect(
      execute(
        receiver,
        'invitation.accept',
        { token },
        undefined,
        undefined,
        key,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (
        await database.pool.query(
          'SELECT status FROM restaurant_employees WHERE id=$1',
          [employeeId],
        )
      ).rows[0].status,
    ).toBe('disabled');
  });

  it('AC-007 rolls back restaurant creation after audit failure and rechecks access before replay', async () => {
    const f = await fixture();
    const other = await actor();
    const restaurantName = `Rollback ${randomUUID()}`;
    await database.pool.query(`ALTER TABLE audit_events ADD CONSTRAINT test_reject_restaurant_creation
      CHECK (actor_id <> '${other.id}'::uuid) NOT VALID`);
    try {
      await expect(
        execute(other, 'restaurant.create', { name: restaurantName }),
      ).rejects.toMatchObject({ code: '23514' });
    } finally {
      await database.pool.query(
        'ALTER TABLE audit_events DROP CONSTRAINT test_reject_restaurant_creation',
      );
    }
    expect(
      (
        await database.pool.query('SELECT id FROM restaurants WHERE name=$1', [
          restaurantName,
        ])
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM restaurant_employees WHERE user_id=$1',
          [other.id],
        )
      ).rowCount,
    ).toBe(0);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM audit_events WHERE actor_id=$1',
          [other.id],
        )
      ).rowCount,
    ).toBe(0);
    const key = randomUUID();
    const input = {
      name: 'Branch',
      address: 'Street',
      city: 'City',
      department: 'State',
    };
    await execute(
      f.admin,
      'location.create',
      input,
      f.restaurantId,
      undefined,
      key,
    );
    await execute(
      f.owner,
      'employee.update',
      { status: 'suspended' },
      f.restaurantId,
      f.employeeIds[1],
    );
    await expect(
      execute(
        f.admin,
        'location.create',
        input,
        f.restaurantId,
        undefined,
        key,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (
        await database.pool.query(
          'SELECT id FROM locations WHERE restaurant_id=$1',
          [f.restaurantId],
        )
      ).rowCount,
    ).toBe(1);
  });

  it('AC-005 keeps invitation and membership unchanged when inviter targets Owner', async () => {
    const f = await fixture();
    const invitation = await execute(
      f.admin,
      'invitation.create',
      { email: f.owner.email, role: 'employee' },
      f.restaurantId,
    );
    const data = invitation.data as { id: string; token: string };
    await expect(
      execute(f.owner, 'invitation.accept', { token: data.token }),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (
        await database.pool.query(
          'SELECT status FROM invitations WHERE id=$1',
          [data.id],
        )
      ).rows[0].status,
    ).toBe('pending');
    expect(
      (
        await database.pool.query(
          'SELECT r.rol_type FROM restaurant_employees e JOIN roles r ON r.id=e.role_id WHERE e.user_id=$1 AND e.restaurant_id=$2',
          [f.owner.id, f.restaurantId],
        )
      ).rows[0].rol_type,
    ).toBe('owner');
  });

  it('AC-001 creates restaurant and owner once under concurrent replay', async () => {
    const who = await actor();
    const key = randomUUID();
    const input = { name: 'Cafe' };
    const results = await Promise.all([
      execute(who, 'restaurant.create', input, undefined, undefined, key),
      execute(who, 'restaurant.create', input, undefined, undefined, key),
    ]);
    expect(results[0]).toMatchObject({
      data: { name: 'Cafe', status: 'active' },
    });
    expect(results[0]?.data).not.toHaveProperty('slug');
    expect(JSON.parse(JSON.stringify(results[0]))).toEqual(results[1]);
    const rows = await database.pool.query(
      `SELECT r.rol_type FROM restaurant_employees e
      JOIN roles r ON r.id=e.role_id WHERE e.user_id=$1`,
      [who.id],
    );
    expect(rows.rows).toEqual([{ rol_type: 'owner' }]);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM audit_events WHERE actor_id=$1',
          [who.id],
        )
      ).rowCount,
    ).toBe(1);
    await expect(
      execute(
        who,
        'restaurant.create',
        { ...input, name: 'Changed' },
        undefined,
        undefined,
        key,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('AC-008 creates same-name restaurants with independent owners and contacts without slug', async () => {
    const firstOwner = await actor();
    const secondOwner = await actor();
    const name = `Restaurante ${randomUUID()}`;
    const first = (
      await execute(firstOwner, 'restaurant.create', {
        name,
        email: 'CONTACTO@example.test',
        phone: '+573001234567',
      })
    ).data as { id: string };
    const second = (await execute(secondOwner, 'restaurant.create', { name }))
      .data as { id: string };
    expect(first.id).not.toBe(second.id);
    expect(first).toMatchObject({
      name,
      email: 'contacto@example.test',
      phone: '+573001234567',
    });
    expect(first).not.toHaveProperty('slug');
    expect(second).not.toHaveProperty('slug');
    for (const [owner, restaurant] of [
      [firstOwner, first],
      [secondOwner, second],
    ] as const) {
      const listed = await service.query({
        actor: owner,
        collection: 'restaurants',
      });
      expect(listed.data).toEqual([
        expect.objectContaining({ id: restaurant.id, actor_role: 'owner' }),
      ]);
    }
  });

  it('AC-002 rejects cross-restaurant and employee management without effects', async () => {
    const f = await fixture();
    const stranger = await actor();
    await expect(
      execute(stranger, 'restaurant.update', { name: 'Wrong' }, f.restaurantId),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      execute(
        f.employee,
        'restaurant.update',
        { name: 'Wrong' },
        f.restaurantId,
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      execute(
        f.admin,
        'employee.update',
        { status: 'disabled' },
        f.restaurantId,
        f.employeeIds[0],
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (
        await database.pool.query('SELECT name FROM restaurants WHERE id=$1', [
          f.restaurantId,
        ])
      ).rows[0].name,
    ).toBe('Restaurant');
    expect(
      (
        await database.pool.query(
          'SELECT id FROM audit_events WHERE restaurant_id=$1',
          [f.restaurantId],
        )
      ).rowCount,
    ).toBe(0);
  });

  it('AC-003 manages locations logically and protects suspended restaurants', async () => {
    const f = await fixture();
    const created = await execute(
      f.admin,
      'location.create',
      { name: 'Branch', address: 'Street', city: 'City', department: 'State' },
      f.restaurantId,
    );
    const locationId = (created.data as { id: string }).id;
    await execute(
      f.admin,
      'location.update',
      { status: 'inactive' },
      f.restaurantId,
      locationId,
    );
    expect(
      (
        await database.pool.query('SELECT status FROM locations WHERE id=$1', [
          locationId,
        ])
      ).rows[0].status,
    ).toBe('inactive');
    await execute(
      f.admin,
      'restaurant.update',
      { status: 'suspended' },
      f.restaurantId,
    );
    expect(
      (await service.query({ actor: f.admin, collection: 'restaurants' })).data,
    ).toEqual([
      expect.objectContaining({ id: f.restaurantId, status: 'suspended' }),
    ]);
    await execute(
      f.admin,
      'location.update',
      { status: 'active' },
      f.restaurantId,
      locationId,
    );
    await execute(
      f.admin,
      'restaurant.update',
      { status: 'active' },
      f.restaurantId,
    );
    expect(
      (
        await database.pool.query(
          'SELECT status FROM restaurants WHERE id=$1',
          [f.restaurantId],
        )
      ).rows[0].status,
    ).toBe('active');
  });

  it('AC-004 invites by verified email, stores only hashed/encrypted token and accepts once', async () => {
    const f = await fixture();
    const receiver = await actor();
    const key = randomUUID();
    const invitation = await execute(
      f.admin,
      'invitation.create',
      { email: receiver.email.toUpperCase(), role: 'employee' },
      f.restaurantId,
      undefined,
      key,
    );
    const data = invitation.data as {
      id: string;
      token: string;
      expires_at: string;
    };
    expect(data.token).toHaveLength(43);
    expect(data).not.toHaveProperty('token_hash');
    expect(data).not.toHaveProperty('token_encrypted');
    const replay = await execute(
      f.admin,
      'invitation.create',
      {
        email: receiver.email.toUpperCase(),
        role: 'employee',
      },
      f.restaurantId,
      undefined,
      key,
    );
    expect(replay).toEqual(invitation);
    const storedReplay = await database.pool.query(
      'SELECT result FROM idempotency_records WHERE actor_id=$1 AND key=$2',
      [f.admin.id, key],
    );
    expect(storedReplay.rows).toHaveLength(1);
    expect(storedReplay.rows[0].result.data.token_encrypted).toEqual(
      expect.any(String),
    );
    expect(JSON.stringify(storedReplay.rows)).not.toContain(data.token);
    const audit = await database.pool.query(
      'SELECT action,details FROM audit_events WHERE restaurant_id=$1',
      [f.restaurantId],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].action).toBe('invitation.create');
    expect(JSON.stringify(audit.rows)).not.toContain(data.token);
    expect(new Date(data.expires_at).getTime() - date.getTime()).toBe(
      7 * 86400000,
    );
    const persisted = await database.pool.query(
      'SELECT * FROM invitations WHERE id=$1',
      [data.id],
    );
    expect(JSON.stringify(persisted.rows)).not.toContain(data.token);
    expect(
      JSON.stringify(
        (
          await database.pool.query(
            'SELECT result FROM idempotency_records WHERE actor_id=$1',
            [f.admin.id],
          )
        ).rows,
      ),
    ).not.toContain(data.token);
    await expect(
      execute(await actor(), 'invitation.accept', { token: data.token }),
    ).rejects.toMatchObject({ status: 403 });
    const first = await execute(receiver, 'invitation.accept', {
      token: data.token,
    });
    const second = await execute(receiver, 'invitation.accept', {
      token: data.token,
    });
    expect(first).toEqual(second);
    expect(
      (
        await database.pool.query(
          'SELECT id FROM restaurant_employees WHERE user_id=$1 AND restaurant_id=$2',
          [receiver.id, f.restaurantId],
        )
      ).rowCount,
    ).toBe(1);
  });

  it('AC-005 rejects revoked, expired invitations and changed issuer permissions', async () => {
    const f = await fixture();
    const receiver = await actor();
    const create = async () =>
      (
        await execute(
          f.owner,
          'invitation.create',
          { email: receiver.email, role: 'admin' },
          f.restaurantId,
        )
      ).data as { id: string; token: string };
    const revoked = await create();
    await execute(f.owner, 'invitation.revoke', {}, f.restaurantId, revoked.id);
    await expect(
      execute(receiver, 'invitation.accept', { token: revoked.token }),
    ).rejects.toMatchObject({ status: 409 });
    const expired = await create();
    date = new Date(date.getTime() + 7 * 86400000);
    await expect(
      execute(receiver, 'invitation.accept', { token: expired.token }),
    ).rejects.toMatchObject({ status: 409 });
    const pending = (
      await execute(
        f.admin,
        'invitation.create',
        { email: receiver.email, role: 'employee' },
        f.restaurantId,
      )
    ).data as { token: string };
    await execute(
      f.owner,
      'employee.update',
      { role: 'employee' },
      f.restaurantId,
      f.employeeIds[1],
    );
    await expect(
      execute(receiver, 'invitation.accept', { token: pending.token }),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (
        await database.pool.query(
          'SELECT id FROM restaurant_employees WHERE user_id=$1 AND restaurant_id=$2',
          [receiver.id, f.restaurantId],
        )
      ).rowCount,
    ).toBe(0);
  });

  it('AC-006 paginates membership-scoped lists without revealing invitation tokens', async () => {
    const f = await fixture();
    const receiver = await actor();
    await execute(
      f.admin,
      'invitation.create',
      { email: receiver.email, role: 'employee' },
      f.restaurantId,
    );
    const page = await service.query({
      actor: f.owner,
      collection: 'employees',
      restaurantId: f.restaurantId,
      limit: 2,
    });
    expect(page.data).toHaveLength(2);
    expect(page.next_cursor).toEqual(expect.any(String));
    const next = await service.query({
      actor: f.owner,
      collection: 'employees',
      restaurantId: f.restaurantId,
      limit: 2,
      cursor: page.next_cursor as string,
    });
    expect(next.data).toHaveLength(1);
    expect(next.next_cursor).toBeNull();
    const invitations = await service.query({
      actor: f.owner,
      collection: 'invitations',
      restaurantId: f.restaurantId,
    });
    expect(JSON.stringify(invitations)).not.toMatch(/token|hash|encrypted/);
    await expect(
      service.query({
        actor: receiver,
        collection: 'employees',
        restaurantId: f.restaurantId,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
