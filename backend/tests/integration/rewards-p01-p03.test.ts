import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { AppError } from '../../src/application/errors.js';
import { createTestDatabase, type TestDatabase } from '../helpers/database.js';

const HOUR = 3_600_000;

describe('NEXT-007 P-01 y P-03 premios en la tarjeta y escaneo de comprobantes', () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let clock = Date.parse('2026-11-01T12:00:00Z');
  const now = () => new Date(clock);
  const owner = randomUUID();
  const staffA = randomUUID();
  const restaurant = randomUUID();
  const locA = randomUUID();
  const publicCode = `p01-${randomUUID().slice(0, 18)}`;
  const people = new Map<string, string>([
    [owner, 'owner-p01@example.test'],
    [staffA, 'a-p01@example.test'],
  ]);
  let phoneSeq = 3200000000;
  let keySeq = 0;

  beforeAll(async () => {
    database = await createTestDatabase();
    for (const [id, email] of people)
      await database.pool.query(
        "INSERT INTO users(id,full_name,email,status,created_at,updated_at) VALUES($1,'Person',$2,'active',now(),now())",
        [id, email],
      );
    await database.pool.query(
      "INSERT INTO restaurants(id,name,owner_user_id,status,created_at,updated_at) VALUES($1,'P01',$2,'active',now(),now())",
      [restaurant, owner],
    );
    const ownerRole = randomUUID();
    const employeeRole = randomUUID();
    await database.pool.query(
      "INSERT INTO roles(id,rol_type,created_at) VALUES($1,'owner',now()),($2,'employee',now())",
      [ownerRole, employeeRole],
    );
    for (const [userId, roleId] of [
      [owner, ownerRole],
      [staffA, employeeRole],
    ])
      await database.pool.query(
        "INSERT INTO restaurant_employees(id,user_id,restaurant_id,role_id,status,joined_at,created_at,updated_at) VALUES($1,$2,$3,$4,'active',now(),now(),now())",
        [randomUUID(), userId, restaurant, roleId],
      );
    await database.pool.query(
      "INSERT INTO locations(id,restaurant_id,name,address,city,department,status,created_at,updated_at) VALUES($1,$2,'Centro','Calle 1','','','active',now(),now())",
      [locA, restaurant],
    );
    await database.pool.query(
      `INSERT INTO employee_locations(employee_id,location_id,created_at)
       SELECT id,$3,now() FROM restaurant_employees WHERE user_id=$1 AND restaurant_id=$2`,
      [staffA, restaurant, locA],
    );
    await database.pool.query(
      `INSERT INTO loyalty_programs(id,restaurant_id,name,public_code,stamps_required,reward_description,status,created_at,updated_at)
       VALUES($1,$2,'P01',$3,2,'Postre','active',now(),now())`,
      [randomUUID(), restaurant, publicCode],
    );
    app = createApp({
      pool: database.pool,
      cardTokenEncryptionKey: 'ab'.repeat(32),
      publicOrigin: 'https://loyalty.test',
      now,
      identityProvider: {
        async verifyAccessToken(token: string) {
          const email = people.get(token);
          if (!email) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid');
          return { id: token, email, emailVerified: true };
        },
      },
    });
  });
  afterAll(async () => {
    if (database) await database.cleanup();
  });

  const call = (
    method: string,
    path: string,
    options: {
      actor?: string;
      customer?: string;
      body?: unknown;
      key?: string;
    } = {},
  ) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: {
        ...(options.actor ? { Authorization: `Bearer ${options.actor}` } : {}),
        ...(options.customer ? { 'x-customer-session': options.customer } : {}),
        ...(options.body !== undefined
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(options.key ? { 'Idempotency-Key': options.key } : {}),
        Origin: 'https://loyalty.test',
      },
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
    });

  type Customer = { session: string; cardId: string };
  async function newCustomer(): Promise<Customer> {
    const res = await call('POST', '/customer/enrollments', {
      body: {
        phone: String(phoneSeq++),
        country: 'CO',
        public_code: publicCode,
      },
    });
    expect(res.status).toBe(201);
    return {
      session: res.headers.get('x-customer-token') ?? '',
      cardId: (await res.json()).data.card.id as string,
    };
  }
  async function stamp(c: Customer) {
    const qr = await call('GET', `/customer/cards/${c.cardId}/qr`, {
      customer: c.session,
    });
    const token = (await qr.json()).data.token as string;
    const res = await call('POST', '/operator/purchases', {
      actor: staffA,
      key: `k-${++keySeq}`,
      body: { restaurant_id: restaurant, token },
    });
    expect(res.status).toBe(201);
    clock += 5 * HOUR;
    return (await res.json()).data.card;
  }
  // Meta de 2 sellos: dos compras producen un premio disponible.
  async function withReward(): Promise<{ c: Customer; card: any }> {
    const c = await newCustomer();
    await stamp(c);
    return { c, card: await stamp(c) };
  }
  const cardView = async (c: Customer) =>
    (
      await (
        await call('GET', `/customer/cards/${c.cardId}`, {
          customer: c.session,
        })
      ).json()
    ).data;
  const scan = (token: string, restaurantId = restaurant) =>
    call('POST', '/operator/scans', {
      actor: staffA,
      body: { restaurant_id: restaurantId, purpose: 'reward', token },
    });
  const redeem = (token: string) =>
    call('POST', '/operator/redemptions', {
      actor: staffA,
      key: `r-${++keySeq}`,
      body: { restaurant_id: restaurant, token, confirm: true },
    });

  it('P-01: redeemed_at es null mientras esté disponible y fecha tras canjear', async () => {
    const { c, card } = await withReward();
    expect(card.rewards[0].status).toBe('available');
    expect(card.rewards[0].redeemed_at).toBeNull();
    expect((await redeem(card.rewards[0].voucher.token)).status).toBe(201);
    const after = await cardView(c);
    expect(after.rewards[0].status).toBe('redeemed');
    expect(after.rewards[0].redeemed_at).toBe(new Date(clock).toISOString());
    expect(after.rewards[0].voucher).toBeNull();
  });

  it('P-01: un premio disponible antiguo sigue en la lista con comprobante pese a 25 entregados más recientes', async () => {
    const { c, card } = await withReward();
    const oldId = card.rewards[0].id as string;
    const membership = (
      await database.pool.query(
        'SELECT membership_id FROM loyalty_cards WHERE id=$1',
        [c.cardId],
      )
    ).rows[0].membership_id as string;
    await database.pool.query(
      "UPDATE rewards SET earned_at='2020-01-01T00:00:00Z' WHERE id=$1",
      [oldId],
    );
    for (let i = 0; i < 25; i++)
      await database.pool.query(
        `INSERT INTO rewards(id,membership_id,description,stamps_spent,accounting_mode,status,earned_at,redeemed_at)
         VALUES($1,$2,'Postre',2,'debit_on_redemption','redeemed',$3,$3)`,
        [
          randomUUID(),
          membership,
          new Date(Date.parse('2026-10-01T00:00:00Z') + i * HOUR),
        ],
      );
    const view = await cardView(c);
    expect(view.rewards.length).toBe(26);
    const old = view.rewards.find((r: any) => r.id === oldId);
    expect(old.status).toBe('available');
    expect(old.voucher.token).toMatch(/\S+/);
    const dates = view.rewards.map((r: any) => Date.parse(r.earned_at));
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
    expect(view.rewards.at(-1).id).toBe(oldId);
  });

  it('P-01: devuelve como máximo 200 premios', async () => {
    const { c } = await withReward();
    const membership = (
      await database.pool.query(
        'SELECT membership_id FROM loyalty_cards WHERE id=$1',
        [c.cardId],
      )
    ).rows[0].membership_id as string;
    for (let i = 0; i < 210; i++)
      await database.pool.query(
        `INSERT INTO rewards(id,membership_id,description,stamps_spent,accounting_mode,status,earned_at,redeemed_at)
         VALUES($1,$2,'Postre',2,'debit_on_redemption','redeemed',$3,$3)`,
        [
          randomUUID(),
          membership,
          new Date(Date.parse('2030-01-01T00:00:00Z') + i * HOUR),
        ],
      );
    const view = await cardView(c);
    expect(view.rewards).toHaveLength(200);
    expect(
      view.rewards.filter((r: any) => r.status === 'available'),
    ).toHaveLength(1);
  });

  it('P-03: escanear un premio entregado da 409 VOUCHER_CONSUMED', async () => {
    const { card } = await withReward();
    const token = card.rewards[0].voucher.token as string;
    expect((await scan(token)).status).toBe(200);
    expect((await redeem(token)).status).toBe(201);
    const res = await scan(token);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe('VOUCHER_CONSUMED');
    expect(body.error.message).toBe('Este premio ya fue usado.');
  });

  it('P-03: un comprobante caducado de un premio disponible da 409 VOUCHER_EXPIRED', async () => {
    const { card } = await withReward();
    const token = card.rewards[0].voucher.token as string;
    await database.pool.query(
      "UPDATE reward_vouchers SET expires_at='2020-01-01T00:00:00Z' WHERE reward_id=$1",
      [card.rewards[0].id],
    );
    const res = await scan(token);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe('VOUCHER_EXPIRED');
    expect(body.error.message).toBe(
      'El comprobante ha caducado. Solicita uno nuevo.',
    );
  });

  it('P-03: comprobante en estado expired también da VOUCHER_EXPIRED', async () => {
    const { card } = await withReward();
    const token = card.rewards[0].voucher.token as string;
    await database.pool.query(
      "UPDATE reward_vouchers SET status='expired' WHERE reward_id=$1",
      [card.rewards[0].id],
    );
    const res = await scan(token);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('VOUCHER_EXPIRED');
  });

  it('P-03: revocado, de otro restaurante o inexistente siguen dando 404', async () => {
    const { card } = await withReward();
    const token = card.rewards[0].voucher.token as string;
    await database.pool.query(
      "UPDATE reward_vouchers SET status='revoked' WHERE reward_id=$1",
      [card.rewards[0].id],
    );
    expect((await scan(token)).status).toBe(404);
    expect((await scan('Z'.repeat(43))).status).toBe(404);
    const other = await withReward();
    expect(
      (await scan(other.card.rewards[0].voucher.token, randomUUID())).status,
    ).toBeGreaterThanOrEqual(403);
  });

  it('P-03: un premio cancelado da 404', async () => {
    const { card } = await withReward();
    const token = card.rewards[0].voucher.token as string;
    await database.pool.query(
      "UPDATE rewards SET status='cancelled' WHERE id=$1",
      [card.rewards[0].id],
    );
    expect((await scan(token)).status).toBe(404);
  });
});
