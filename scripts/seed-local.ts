import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { PgBranchRepository } from '../backend/src/infrastructure/branch-repository.js';
import { LocalAuthStore } from '../backend/src/infrastructure/local-auth.js';
import { PgNextRepository } from '../backend/src/infrastructure/next-repository.js';
import { createTokenCodec } from '../backend/src/infrastructure/token-codec.js';

/**
 * Seed local e idempotente (AUTH_PROVIDER=local, sin Supabase).
 * Solo desarrollo: las contraseñas son conocidas.
 */
const ADMIN_PASSWORD = 'Admin123!';
const STAFF_PASSWORD = 'Empleado123!';
const COUNTRY = 'CO';
const STAMPS_REQUIRED = 5;
const RESTAURANT_NAME = 'Demo Café';
const PROGRAM_NAME = 'Tarjeta Demo Café';

const BRANCHES = [
  {
    name: 'Sucursal Centro',
    address: 'Calle 10 # 5-20',
    point: 'Caja principal',
  },
  { name: 'Sucursal Norte', address: 'Carrera 15 # 90-10', point: 'Barra' },
];
const STAFF = [
  {
    name: 'Empleado Centro',
    email: 'empleado.centro@demo.local',
    phone: '+573001000001',
    branch: 0,
  },
  {
    name: 'Empleado Norte',
    email: 'empleado.norte@demo.local',
    phone: '+573001000002',
    branch: 1,
  },
];
const CUSTOMERS = [
  { label: 'Cliente nueva (0 sellos)', phone: '+573001110001', stamps: 0 },
  { label: 'Cliente con 3 sellos', phone: '+573001110002', stamps: 3 },
  {
    label: 'Cliente con premio pendiente',
    phone: '+573001110003',
    stamps: STAMPS_REQUIRED,
  },
];
const ADMIN = {
  name: 'Admin Demo',
  email: 'admin@demo.local',
  phone: '+573001000000',
};

export interface SeedRow {
  role: string;
  name: string;
  email: string;
  password: string;
  phone: string;
  branch: string;
}

export interface SeedResult {
  rows: SeedRow[];
  publicCode: string;
  restaurantId: string;
}

export async function runSeed(
  pool: Pool,
  options: { cardTokenEncryptionKey: string; log?: (line: string) => void },
): Promise<SeedResult> {
  const log = options.log ?? (() => undefined);
  const auth = new LocalAuthStore(pool);
  const branches = new PgBranchRepository(pool);
  const codec = createTokenCodec(options.cardTokenEncryptionKey);

  const userByEmail = async (email: string) =>
    (
      await pool.query<{ id: string }>(
        'SELECT id FROM users WHERE lower(email)=$1',
        [email],
      )
    ).rows[0]?.id;

  // Dueño
  let adminId = await userByEmail(ADMIN.email);
  if (!adminId) {
    adminId = (
      await auth.createUser({
        email: ADMIN.email,
        password: ADMIN_PASSWORD,
        fullName: ADMIN.name,
        phone: ADMIN.phone,
      })
    ).id;
    log('admin creado');
  }

  // Restaurante + vínculo de dueño
  let restaurantId = (
    await pool.query<{ id: string }>(
      'SELECT id FROM restaurants WHERE owner_user_id=$1 AND name=$2',
      [adminId, RESTAURANT_NAME],
    )
  ).rows[0]?.id;
  if (!restaurantId) {
    restaurantId = randomUUID();
    await pool.query(
      "INSERT INTO restaurants(id,name,owner_user_id,status,created_at,updated_at) VALUES($1,$2,$3,'active',now(),now())",
      [restaurantId, RESTAURANT_NAME, adminId],
    );
    log('restaurante creado');
  }
  const ownerRole = (
    await pool.query<{ id: string }>(
      `INSERT INTO roles(id,rol_type,created_at) VALUES($1,'owner',now())
       ON CONFLICT(rol_type) DO UPDATE SET rol_type=EXCLUDED.rol_type RETURNING id`,
      [randomUUID()],
    )
  ).rows[0]?.id as string;
  await pool.query(
    `INSERT INTO restaurant_employees(id,user_id,restaurant_id,role_id,status,joined_at,created_at,updated_at)
     SELECT $1,$2,$3,$4,'active',now(),now(),now()
     WHERE NOT EXISTS (SELECT 1 FROM restaurant_employees WHERE user_id=$2 AND restaurant_id=$3)`,
    [randomUUID(), adminId, restaurantId, ownerRole],
  );

  // Programa publicado
  let publicCode: string =
    (
      await pool.query<{ public_code: string }>(
        'SELECT public_code FROM loyalty_programs WHERE restaurant_id=$1 ORDER BY created_at LIMIT 1',
        [restaurantId],
      )
    ).rows[0]?.public_code ?? '';
  if (!publicCode) {
    publicCode = codec.generate();
    await pool.query(
      `INSERT INTO loyalty_programs(id,restaurant_id,name,public_code,stamps_required,reward_description,status,created_at,updated_at)
       VALUES($1,$2,$3,$4,$5,'Café gratis','active',now(),now())`,
      [randomUUID(), restaurantId, PROGRAM_NAME, publicCode, STAMPS_REQUIRED],
    );
    log('programa creado');
  }

  // Sucursales
  const branchIds: string[] = [];
  for (const branch of BRANCHES) {
    let id = (
      await pool.query<{ id: string }>(
        'SELECT id FROM locations WHERE restaurant_id=$1 AND name=$2',
        [restaurantId, branch.name],
      )
    ).rows[0]?.id;
    if (!id) {
      id = (
        await branches.createBranch(adminId, restaurantId, {
          name: branch.name,
          address: branch.address,
          physical_point: branch.point,
        })
      ).id;
      log(`sucursal creada: ${branch.name}`);
    }
    branchIds.push(id);
  }

  // Empleados, uno por sucursal
  const staffIds: string[] = [];
  for (const person of STAFF) {
    const locationId = branchIds[person.branch] as string;
    if (!(await userByEmail(person.email))) {
      await branches.createEmployee(adminId, restaurantId, {
        email: person.email,
        full_name: person.name,
        location_ids: [locationId],
        password: STAFF_PASSWORD,
      });
      log(`empleado creado: ${person.email}`);
    }
    const userId = (await userByEmail(person.email)) as string;
    // Entran directo: sin cambio de contraseña obligatorio.
    await pool.query(
      'UPDATE users SET must_change_password=false,phone=$2,updated_at=now() WHERE id=$1',
      [userId, person.phone],
    );
    staffIds.push(userId);
  }

  // Clientes y sellos (reloj de siembra 1 día atrás: la espera de 4 h ya pasó)
  const clock = Date.now() - 24 * 3_600_000;
  const next = new PgNextRepository(pool, {
    tokenEncryptionKey: options.cardTokenEncryptionKey,
    now: () => new Date(clock),
    stampCooldownMinutes: 0,
  });
  const stamper = staffIds[0] as string;
  for (const customer of CUSTOMERS) {
    const exists = (
      await pool.query(
        `SELECT 1 FROM customers c JOIN memberships m ON m.user_id=c.id
         JOIN loyalty_programs p ON p.id=m.program_id
         WHERE c.phone=$1 AND p.restaurant_id=$2 AND m.status<>'closed'`,
        [customer.phone, restaurantId],
      )
    ).rowCount;
    if (exists) continue;
    const enrolled = await next.enrollByPhone({
      publicCode,
      phone: customer.phone,
      country: COUNTRY,
    });
    const principal = await next.authenticate(enrolled.token);
    for (let i = 0; i < customer.stamps; i++) {
      const qr = await next.getCardQr(principal, enrolled.card.id);
      await next.purchase({
        userId: stamper,
        restaurantId,
        token: qr.token,
        saleReference: null,
        locationId: branchIds[0] as string,
        key: randomUUID(),
        requestId: randomUUID(),
      });
    }
    log(`cliente creado: ${customer.phone}`);
  }

  const rows: SeedRow[] = [
    {
      role: 'admin',
      name: ADMIN.name,
      email: ADMIN.email,
      password: ADMIN_PASSWORD,
      phone: ADMIN.phone,
      branch: 'todas',
    },
    ...STAFF.map((p) => ({
      role: 'empleado',
      name: p.name,
      email: p.email,
      password: STAFF_PASSWORD,
      phone: p.phone,
      branch: (BRANCHES[p.branch] as { name: string }).name,
    })),
    ...CUSTOMERS.map((c) => ({
      role: 'cliente',
      name: c.label,
      email: '-',
      password: '-',
      phone: c.phone,
      branch: '-',
    })),
  ];
  return { rows, publicCode, restaurantId };
}

export function formatTable(rows: SeedRow[]): string {
  const head = ['rol', 'nombre', 'correo', 'contraseña', 'celular', 'sucursal'];
  const data = rows.map((r) => [
    r.role,
    r.name,
    r.email,
    r.password,
    r.phone,
    r.branch,
  ]);
  const widths = head.map((h, i) =>
    Math.max(h.length, ...data.map((r) => (r[i] as string).length)),
  );
  const line = (cells: string[]) =>
    cells.map((c, i) => c.padEnd(widths[i] as number)).join(' | ');
  return [
    line(head),
    widths.map((w) => '-'.repeat(w)).join('-+-'),
    ...data.map(line),
  ].join('\n');
}

async function main() {
  if (process.env.NODE_ENV === 'production')
    throw new Error(
      'El seed de desarrollo no se ejecuta con NODE_ENV=production.',
    );
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl)
    throw new Error('Falta DATABASE_URL en el entorno o en .env.');
  const key = process.env.CARD_TOKEN_ENCRYPTION_KEY?.trim() ?? '';
  if (!/^[0-9a-f]{64}$/i.test(key))
    throw new Error(
      'CARD_TOKEN_ENCRYPTION_KEY debe tener 64 caracteres hexadecimales.',
    );
  const pool = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 10000,
  });
  try {
    const result = await runSeed(pool, {
      cardTokenEncryptionKey: key,
      log: (line) => console.log(`- ${line}`),
    });
    console.log(`\n${formatTable(result.rows)}\n`);
    console.log(`Inscripción de clientes: /join/${result.publicCode}`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
