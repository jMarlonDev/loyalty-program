import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { AppError } from '../../src/application/errors.js';
import { createTestDatabase, type TestDatabase } from '../helpers/database.js';

describe('NEXT-006 D-01 inscripción por teléfono, cierre y transferencia', () => {
  let database: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let skewMs = 0;
  const owner = randomUUID();
  const employee = randomUUID();
  const employeeRow = randomUUID();
  const restaurant = randomUUID();
  const publicCode = `d01-${randomUUID().slice(0, 18)}`;
  const people = new Map<string, string>([
    [owner, 'owner-d01@example.test'],
    [employee, 'employee-d01@example.test'],
  ]);

  beforeAll(async () => {
    database = await createTestDatabase();
    for (const [id, email] of people)
      await database.pool.query(
        "INSERT INTO users(id,full_name,email,status,created_at,updated_at) VALUES($1,'Person',$2,'active',now(),now())",
        [id, email],
      );
    const ownerRole = randomUUID();
    const employeeRole = randomUUID();
    await database.pool.query(
      "INSERT INTO roles(id,rol_type,created_at) VALUES($1,'owner',now()),($2,'employee',now())",
      [ownerRole, employeeRole],
    );
    await database.pool.query(
      "INSERT INTO restaurants(id,name,owner_user_id,status,created_at,updated_at) VALUES($1,'D01',$2,'active',now(),now())",
      [restaurant, owner],
    );
    for (const [id, userId, roleId] of [
      [randomUUID(), owner, ownerRole],
      [employeeRow, employee, employeeRole],
    ])
      await database.pool.query(
        "INSERT INTO restaurant_employees(id,user_id,restaurant_id,role_id,status,joined_at,created_at,updated_at) VALUES($1,$2,$3,$4,'active',now(),now(),now())",
        [id, userId, restaurant, roleId],
      );
    // BRANCH-001: el empleado solo opera en las sucursales asignadas.
    await database.pool.query(
      "INSERT INTO locations(id,restaurant_id,name,address,city,department,status,created_at,updated_at) VALUES(gen_random_uuid(),$1,'Principal','Calle 1','','','active',now(),now())",
      [restaurant],
    );
    await database.pool.query(
      `INSERT INTO employee_locations(employee_id,location_id,created_at)
       SELECT e.id,l.id,now() FROM restaurant_employees e JOIN locations l ON l.restaurant_id=e.restaurant_id
       WHERE e.restaurant_id=$1 AND e.user_id<>$2`,
      [restaurant, owner],
    );
    await database.pool.query(
      `INSERT INTO loyalty_programs(id,restaurant_id,name,public_code,stamps_required,reward_description,status,created_at,updated_at)
       VALUES($1,$2,'D01',$3,3,'Premio','active',now(),now())`,
      [randomUUID(), restaurant, publicCode],
    );
    app = createApp({
      pool: database.pool,
      cardTokenEncryptionKey: 'ab'.repeat(32),
      // D-06: estas pruebas encadenan compras; la espera se prueba en stamps-d06.
      stampCooldownMinutes: 0,
      publicOrigin: 'https://loyalty.test',
      now: () => new Date(Date.now() + skewMs),
      identityProvider: {
        async verifyAccessToken(token) {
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

  const request = (
    method: string,
    path: string,
    options: {
      actor?: string;
      customer?: string;
      body?: unknown;
      key?: string;
      ip?: string;
    } = {},
  ) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: {
        ...(options.actor ? { Authorization: `Bearer ${options.actor}` } : {}),
        ...(options.customer ? { 'x-customer-session': options.customer } : {}),
        ...(options.ip ? { 'x-loyalty-client-address': options.ip } : {}),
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
  const enroll = (phone: string, country = 'CO', ip?: string) =>
    request('POST', '/customer/enrollments', {
      body: { public_code: publicCode, phone, country },
      ...(ip ? { ip } : {}),
    });
  const count = async (sql: string, args: unknown[] = []) =>
    (await database.pool.query(sql, args)).rows[0].n as number;
  const auditCount = (action: string) =>
    count('SELECT count(*)::int AS n FROM audit_events WHERE action=$1', [
      action,
    ]);
  const openMemberships = (phone: string) =>
    count(
      "SELECT count(*)::int AS n FROM memberships m JOIN customers c ON c.id=m.user_id WHERE c.phone=$1 AND m.status<>'closed'",
      [phone],
    );

  it('crea una tarjeta con 0 sellos para un número nuevo y audita CARD_CREATED', async () => {
    const response = await enroll('3101000001');
    expect(response.status).toBe(201);
    expect(response.headers.get('x-customer-token')).toMatch(
      /^[A-Za-z0-9_-]{43}$/,
    );
    const data = (await response.json()).data;
    expect(data.existing).toBe(false);
    expect(data.reenrollment).toBe(false);
    expect(data.card.balance).toBe(0);
    expect(data.card.cycle.stamps).toBe(0);
    expect(await auditCount('CARD_CREATED')).toBeGreaterThanOrEqual(1);
  });

  it('rechaza el mismo número con tarjeta activa desde otro dispositivo sin revelar datos', async () => {
    const first = await enroll('3101000002');
    expect(first.status).toBe(201);
    const before = await auditCount('ENROLL_REJECTED_ACTIVE');
    const second = await enroll('3101000002');
    expect(second.status).toBe(409);
    expect(second.headers.get('x-customer-token')).toBeNull();
    const text = await second.text();
    const body = JSON.parse(text);
    expect(body.error.code).toBe('CARD_ALREADY_ACTIVE');
    expect(body.error.message).toBe('Este número ya tiene una tarjeta activa.');
    expect(body.data).toBeUndefined();
    expect(text).not.toMatch(/"card"|stamps|balance|3101000002/);
    expect(await auditCount('ENROLL_REJECTED_ACTIVE')).toBe(before + 1);
    expect(await openMemberships('+573101000002')).toBe(1);
  });

  it('devuelve la misma tarjeta al dispositivo con sesión sin crear otra membresía', async () => {
    const first = await enroll('3101000003');
    const token = first.headers.get('x-customer-token') ?? '';
    const cardId = (await first.json()).data.card.id;
    const again = await request('POST', '/customer/enrollments', {
      customer: token,
      body: { public_code: publicCode },
    });
    expect(again.status).toBe(200);
    const data = (await again.json()).data;
    expect(data.existing).toBe(true);
    expect(data.same_program).toBe(true);
    expect(data.card.id).toBe(cardId);
    expect(await openMemberships('+573101000003')).toBe(1);
  });

  it('GRACE-001: cerrar deja la tarjeta cerrada 10 días (sin sellos ni premios) y después se borra', async () => {
    const first = await enroll('3101000004');
    const token = first.headers.get('x-customer-token') ?? '';
    const cardId = (await first.json()).data.card.id;
    const qr = await request('GET', `/customer/cards/${cardId}/qr`, {
      customer: token,
    });
    const cardToken = (await qr.json()).data.token;
    for (let i = 1; i <= 4; i++) {
      const purchase = await request('POST', '/operator/purchases', {
        actor: employee,
        key: `close-${i}`,
        body: {
          restaurant_id: restaurant,
          token: cardToken,
          sale_reference: `CLOSE-${i}`,
        },
      });
      expect(purchase.status).toBe(201);
    }
    const before = await auditCount('CARD_CLOSED');
    const noConfirm = await request('POST', `/customer/cards/${cardId}/close`, {
      customer: token,
      body: { confirm: false },
    });
    expect(noConfirm.status).toBe(400);

    const closed = await request('POST', `/customer/cards/${cardId}/close`, {
      customer: token,
      body: { confirm: true },
    });
    expect(closed.status).toBe(200);
    expect(closed.headers.get('x-customer-clear')).toBe('1');
    expect((await closed.json()).data).toEqual({
      stamps_lost: 1,
      rewards_lost: 1,
    });
    const rows = await database.pool.query(
      `SELECT m.status AS m,c.status AS c,
        (SELECT array_agg(status) FROM rewards WHERE membership_id=m.id) AS rewards
       FROM loyalty_cards c JOIN memberships m ON m.id=c.membership_id WHERE c.id=$1`,
      [cardId],
    );
    expect(rows.rows[0]).toMatchObject({
      m: 'closed',
      c: 'closed',
      rewards: ['cancelled'],
    });
    const audit = await database.pool.query(
      "SELECT details FROM audit_events WHERE action='CARD_CLOSED' AND details->>'card_id'=$1",
      [cardId],
    );
    expect(audit.rows[0].details).toMatchObject({
      stamps_lost: 1,
      rewards_lost: 1,
      purge_at: expect.any(String),
      phone: expect.not.stringContaining('1000004'),
    });
    const afterClose = await request('GET', '/customer/cards', {
      customer: token,
    });
    expect(afterClose.status).toBe(401);
    expect(await auditCount('CARD_CLOSED')).toBe(before + 1);

    // Visible para el empleado como cerrada, con la fecha en que se borra.
    const list = await request('GET', `/restaurants/${restaurant}/cards`, {
      actor: employee,
    });
    const row = (
      (await list.json()).data as Array<{
        card_id: string;
        status: string;
        purge_at: string | null;
      }>
    ).find((item) => item.card_id === cardId);
    expect(row?.status).toBe('closed');
    expect(Date.parse(row?.purge_at ?? '')).toBeGreaterThan(Date.now());

    // Pasados 10 días se borra con sus compras y premios.
    skewMs = 11 * 24 * 60 * 60 * 1000;
    try {
      const later = await request('GET', `/restaurants/${restaurant}/cards`, {
        actor: owner,
      });
      expect(later.status).toBe(200);
      expect(
        (await later.json()).data.some(
          (item: { card_id: string }) => item.card_id === cardId,
        ),
      ).toBe(false);
    } finally {
      skewMs = 0;
    }
    expect(
      await count('SELECT count(*)::int AS n FROM loyalty_cards WHERE id=$1', [
        cardId,
      ]),
    ).toBe(0);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM purchases WHERE sale_reference LIKE 'CLOSE-%'`,
      ),
    ).toBe(0);
  });

  it('GRACE-001: si el mismo número vuelve solo, obtiene una tarjeta nueva desde cero y la cerrada se borra', async () => {
    const first = await enroll('3101000005');
    const token = first.headers.get('x-customer-token') ?? '';
    const oldCard = (await first.json()).data.card.id;
    expect(
      (
        await request('POST', `/customer/cards/${oldCard}/close`, {
          customer: token,
          body: { confirm: true },
        })
      ).status,
    ).toBe(200);

    const second = await enroll('3101000005');
    expect(second.status).toBe(201);
    const data = (await second.json()).data;
    expect(data.reenrollment).toBe(false);
    expect(data.card.balance).toBe(0);
    expect(data.card.id).not.toBe(oldCard);

    const list = await request('GET', `/restaurants/${restaurant}/cards`, {
      actor: owner,
    });
    expect(list.status).toBe(200);
    const rows = (await list.json()).data as Array<{
      card_id: string;
      status: string;
      phone_masked: string;
    }>;
    expect(rows.some((row) => row.card_id === oldCard)).toBe(false);
    const entry = rows.find((row) => row.card_id === data.card.id);
    expect(entry?.status).toBe('active');
    expect(entry?.phone_masked).toBe('+57 310 *** 0005');
  });

  it('con dos inscripciones simultáneas del mismo número solo una prospera', async () => {
    const [a, b] = await Promise.all([
      enroll('3101000006'),
      enroll('3101000006'),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await openMemberships('+573101000006')).toBe(1);
  });

  it('trata «300 123 4567» y «+573001234567» como el mismo cliente', async () => {
    const first = await enroll('300 123 4567');
    expect(first.status).toBe(201);
    const second = await enroll('+573001234567');
    expect(second.status).toBe(409);
    expect(
      await count(
        "SELECT count(*)::int AS n FROM customers WHERE phone='+573001234567'",
      ),
    ).toBe(1);
  });

  it('renueva la tarjeta con un QR de un solo uso, revoca el dispositivo anterior y respeta permisos y vencimiento', async () => {
    const first = await enroll('3101000008');
    const oldToken = first.headers.get('x-customer-token') ?? '';
    const cardId = (await first.json()).data.card.id;
    const qr = await request('GET', `/customer/cards/${cardId}/qr`, {
      customer: oldToken,
    });
    const cardToken = (await qr.json()).data.token;
    const stamp = await request('POST', '/operator/purchases', {
      actor: employee,
      key: 'transfer-1',
      body: {
        restaurant_id: restaurant,
        token: cardToken,
        sale_reference: 'TR-1',
      },
    });
    expect(stamp.status).toBe(201);

    const path = `/restaurants/${restaurant}/cards/${cardId}/transfers`;
    // El empleado activo tiene acceso a tarjetas y renovación igual que el admin (teléfono enmascarado).
    expect(
      (
        await request('GET', `/restaurants/${restaurant}/cards`, {
          actor: employee,
        })
      ).status,
    ).toBe(200);
    const empDetail = await request(
      'GET',
      `/restaurants/${restaurant}/cards/${cardId}`,
      { actor: employee },
    );
    expect(empDetail.status).toBe(200);
    expect((await empDetail.json()).data.phone).toBe('+57 310 *** 0008');

    const issued = await request('POST', path, { actor: employee });
    expect(issued.status).toBe(201);
    const transferToken = (await issued.json()).data.token;
    const claimed = await request('POST', '/customer/transfers/claim', {
      body: { token: transferToken },
    });
    expect(claimed.status).toBe(201);
    const newToken = claimed.headers.get('x-customer-token') ?? '';
    expect(newToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newToken).not.toBe(oldToken);
    expect(
      (await request('GET', '/customer/cards', { customer: oldToken })).status,
    ).toBe(401);
    const cards = await request('GET', '/customer/cards', {
      customer: newToken,
    });
    expect(cards.status).toBe(200);
    const mine = (await cards.json()).data[0];
    expect(mine.id).toBe(cardId);
    expect(mine.balance).toBe(1);
    expect(await auditCount('CARD_TRANSFERRED')).toBeGreaterThanOrEqual(1);

    // Segundo uso del mismo código.
    const reused = await request('POST', '/customer/transfers/claim', {
      body: { token: transferToken },
    });
    expect(reused.status).toBe(409);
    expect((await reused.json()).error.code).toBe('TRANSFER_INVALID');

    // Código vencido (>10 min).
    const expiring = await request('POST', path, { actor: owner });
    const expiredToken = (await expiring.json()).data.token;
    skewMs = 11 * 60 * 1000;
    try {
      const late = await request('POST', '/customer/transfers/claim', {
        body: { token: expiredToken },
      });
      expect(late.status).toBe(409);
      expect((await late.json()).error.code).toBe('TRANSFER_INVALID');
    } finally {
      skewMs = 0;
    }
  });

  it('RENEW-001: renovar con número nuevo pasa la tarjeta con sus sellos al número nuevo y libera el anterior', async () => {
    const first = await enroll('3101000009');
    const oldToken = first.headers.get('x-customer-token') ?? '';
    const cardId = (await first.json()).data.card.id;
    const qr = await request('GET', `/customer/cards/${cardId}/qr`, {
      customer: oldToken,
    });
    const stamp = await request('POST', '/operator/purchases', {
      actor: employee,
      key: 'renew-phone-1',
      body: {
        restaurant_id: restaurant,
        token: (await qr.json()).data.token,
        sale_reference: 'RP-1',
      },
    });
    expect(stamp.status).toBe(201);
    const path = `/restaurants/${restaurant}/cards/${cardId}/transfers`;

    // El número nuevo no puede tener ya una tarjeta activa.
    expect((await enroll('3101000010')).status).toBe(201);
    const taken = await request('POST', path, {
      actor: employee,
      body: { phone: '3101000010', country: 'CO' },
    });
    expect(taken.status).toBe(409);
    expect((await taken.json()).error.code).toBe('CARD_ALREADY_ACTIVE');

    const issued = await request('POST', path, {
      actor: employee,
      body: { phone: '310 100 0011', country: 'CO' },
    });
    expect(issued.status).toBe(201);
    const issuedBody = (await issued.json()).data;
    expect(issuedBody.phone_changed).toBe(true);

    const claimed = await request('POST', '/customer/transfers/claim', {
      body: { token: issuedBody.token },
    });
    expect(claimed.status).toBe(201);
    const claimBody = (await claimed.json()).data;
    expect(claimBody.phone_changed).toBe(true);
    expect(claimBody.card.id).toBe(cardId);
    expect(claimBody.card.balance).toBe(1);
    expect(
      (await request('GET', '/customer/cards', { customer: oldToken })).status,
    ).toBe(401);
    expect(await openMemberships('+573101000011')).toBe(1);
    expect(await openMemberships('+573101000009')).toBe(0);

    const detail = await request(
      'GET',
      `/restaurants/${restaurant}/cards/${cardId}`,
      { actor: owner },
    );
    expect((await detail.json()).data.phone).toBe('+573101000011');

    // El número anterior queda libre: se inscribe desde cero.
    const again = await enroll('3101000009');
    expect(again.status).toBe(201);
    expect((await again.json()).data.card.balance).toBe(0);
  });

  it('GRACE-001: el empleado recupera una tarjeta cerrada: tarjeta nueva desde cero en el celular del cliente', async () => {
    const first = await enroll('3101000012');
    const token = first.headers.get('x-customer-token') ?? '';
    const closedId = (await first.json()).data.card.id;
    const qr = await request('GET', `/customer/cards/${closedId}/qr`, {
      customer: token,
    });
    expect(
      (
        await request('POST', '/operator/purchases', {
          actor: employee,
          key: 'recover-1',
          body: {
            restaurant_id: restaurant,
            token: (await qr.json()).data.token,
            sale_reference: 'RC-1',
          },
        })
      ).status,
    ).toBe(201);
    await request('POST', `/customer/cards/${closedId}/close`, {
      customer: token,
      body: { confirm: true },
    });
    const path = `/restaurants/${restaurant}/cards/${closedId}/transfers`;
    const issued = await request('POST', path, { actor: employee });
    expect(issued.status).toBe(201);
    const issuedBody = (await issued.json()).data;
    expect(issuedBody.recovery).toBe(true);

    const claimed = await request('POST', '/customer/transfers/claim', {
      body: { token: issuedBody.token },
    });
    expect(claimed.status).toBe(201);
    const body = (await claimed.json()).data;
    expect(body.recovered).toBe(true);
    expect(body.card.id).not.toBe(closedId);
    expect(body.card.balance).toBe(0);
    const session = claimed.headers.get('x-customer-token') ?? '';
    const mine = await request('GET', '/customer/cards', { customer: session });
    expect((await mine.json()).data[0].id).toBe(body.card.id);
    expect(await openMemberships('+573101000012')).toBe(1);
    expect(await auditCount('CARD_RECOVERED')).toBeGreaterThanOrEqual(1);

    // La nueva queda marcada como reinscrita y la cerrada sigue en el historial.
    const detail = await request(
      'GET',
      `/restaurants/${restaurant}/cards/${body.card.id}`,
      { actor: owner },
    );
    const detailBody = (await detail.json()).data;
    expect(detailBody.is_reenrollment).toBe(true);
    expect(detailBody.previous_cards[0].card_id).toBe(closedId);

    // Con la tarjeta nueva activa no se puede recuperar otra vez.
    const again = await request('POST', path, { actor: employee });
    expect(again.status).toBe(409);
    expect((await again.json()).error.code).toBe('CARD_ALREADY_ACTIVE');
  });

  it('GRACE-001: recuperar con número nuevo crea la tarjeta para ese número; vencido el plazo da 404', async () => {
    const first = await enroll('3101000013');
    const token = first.headers.get('x-customer-token') ?? '';
    const closedId = (await first.json()).data.card.id;
    await request('POST', `/customer/cards/${closedId}/close`, {
      customer: token,
      body: { confirm: true },
    });
    const path = `/restaurants/${restaurant}/cards/${closedId}/transfers`;
    const issued = await request('POST', path, {
      actor: owner,
      body: { phone: '3101000014', country: 'CO' },
    });
    expect(issued.status).toBe(201);
    const claimed = await request('POST', '/customer/transfers/claim', {
      body: { token: (await issued.json()).data.token },
    });
    expect(claimed.status).toBe(201);
    const body = (await claimed.json()).data;
    expect(body).toMatchObject({ recovered: true, phone_changed: true });
    expect(await openMemberships('+573101000014')).toBe(1);
    expect(await openMemberships('+573101000013')).toBe(0);

    const second = await enroll('3101000015');
    const secondToken = second.headers.get('x-customer-token') ?? '';
    const expiredId = (await second.json()).data.card.id;
    await request('POST', `/customer/cards/${expiredId}/close`, {
      customer: secondToken,
      body: { confirm: true },
    });
    skewMs = 11 * 24 * 60 * 60 * 1000;
    try {
      const late = await request(
        'POST',
        `/restaurants/${restaurant}/cards/${expiredId}/transfers`,
        { actor: employee },
      );
      expect(late.status).toBe(404);
    } finally {
      skewMs = 0;
    }
  });

  it('rechaza el sexto intento de inscripción desde la misma IP en una hora', async () => {
    const ip = '203.0.113.77';
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++)
      statuses.push((await enroll(`31020000${10 + i}`, 'CO', ip)).status);
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses[5]).toBe(429);
  });
});
