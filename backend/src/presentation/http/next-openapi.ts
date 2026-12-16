import { openApiDocument } from './openapi.js';

type Schema = Record<string, unknown>;
const establishedSchemas = (
  openApiDocument.components as { schemas: Record<string, Schema> }
).schemas;
const ref = (name: string): Schema => ({
  $ref: `#/components/schemas/${name}`,
});
const string = (maxLength = 255, minLength = 1): Schema => ({
  type: 'string',
  minLength,
  maxLength,
});
const uuid: Schema = { type: 'string', format: 'uuid' };
const date: Schema = { type: 'string', format: 'date-time' };
const integer = (minimum = 0): Schema => ({
  type: 'integer',
  minimum,
  maximum: Number.MAX_SAFE_INTEGER,
});
const enumeration = (...values: string[]): Schema => ({
  type: 'string',
  enum: values,
});
const nullable = (schema: Schema): Schema => ({
  anyOf: [schema, { type: 'null' }],
});
const object = (
  properties: Record<string, Schema>,
  required = Object.keys(properties),
): Schema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const array = (items: Schema): Schema => ({ type: 'array', items });
const token: Schema = { ...string(43, 43), pattern: '^[A-Za-z0-9_-]{43}$' };
const cardQrToken: Schema = {
  ...string(50, 50),
  pattern: '^c1[A-Za-z0-9_-]{48}$',
};
const scanToken: Schema = {
  oneOf: [cardQrToken, token],
};
const publicCode: Schema = { ...string(), pattern: '^[A-Za-z0-9_-]+$' };
const phone: Schema = { ...string(32, 4), pattern: '^[+0-9][0-9 ()-]*$' };
const country: Schema = { ...string(2, 2), pattern: '^[A-Z]{2}$' };
const programProperties: Record<string, Schema> = {
  id: uuid,
  restaurant_id: uuid,
  restaurant_name: string(),
  public_code: publicCode,
  name: string(),
  description: nullable(string(255, 0)),
  stamps_required: integer(1),
  reward_description: string(),
  logo_url: nullable({ ...string(2048), format: 'uri', pattern: '^https://' }),
  background_color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
  text_color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
  card_message: nullable(string(160, 0)),
};

const schemas: Record<string, Schema> = {
  Empty: object({}),
  Error: object({ error: ref('ErrorDetail') }),
  ErrorDetail: object({
    code: string(),
    message: string(2000),
    request_id: string(64),
  }),
  PublicProgram: object({
    ...programProperties,
    status: enumeration('active'),
  }),
  PublicProgramSnapshot: object({
    ...programProperties,
    status: enumeration('active', 'paused', 'ended'),
  }),
  CustomerSessionInput: object({ phone, country, public_code: publicCode }, [
    'phone',
    'country',
  ]),
  CustomerSessionView: object({
    authenticated: { type: 'boolean', const: true },
    card_id: nullable(uuid),
    expires_at: date,
    phone_masked: string(32),
  }),
  CustomerSessionCreated: object({
    authenticated: { type: 'boolean', const: true },
    expires_at: date,
    phone_masked: string(32),
    card: nullable(ref('CustomerCard')),
  }),
  CustomerEnrollmentInput: object({ public_code: publicCode, phone, country }, [
    'public_code',
  ]),
  CustomerEnrollmentResult: object(
    {
      existing: { type: 'boolean' },
      same_program: { type: 'boolean' },
      reenrollment: { type: 'boolean' },
      notice: nullable(string(255)),
      card: ref('CustomerCard'),
    },
    ['existing', 'card'],
  ),
  CardCloseInput: object({ confirm: { type: 'boolean', const: true } }),
  CardCloseResult: object({ stamps_lost: integer(), rewards_lost: integer() }),
  TransferClaimInput: object({ token }),
  TransferClaimResult: object({
    phone_changed: { type: 'boolean' },
    recovered: { type: 'boolean' },
    card: ref('CustomerCard'),
  }),
  CardRenewalInput: object({ phone, country }, []),
  CardTransfer: object({
    token,
    url: string(2048),
    expires_at: date,
    phone_changed: { type: 'boolean' },
    recovery: { type: 'boolean' },
  }),
  RestaurantCardSummary: object({
    card_id: uuid,
    membership_id: uuid,
    program_name: string(),
    status: enumeration('active', 'closed'),
    joined_at: date,
    closed_at: nullable(date),
    purge_at: nullable(date),
    is_reenrollment: { type: 'boolean' },
    previous_cards_count: integer(),
    phone_masked: string(32),
    stamps: integer(),
    pending_rewards: integer(),
  }),
  RestaurantCardDetail: object({
    card_id: uuid,
    program_name: string(),
    status: enumeration('active', 'closed'),
    phone: nullable(string(32)),
    phone_masked: nullable(string(32)),
    joined_at: date,
    closed_at: nullable(date),
    purge_at: nullable(date),
    close_reason: nullable(string(40)),
    is_reenrollment: { type: 'boolean' },
    previous_cards_count: integer(),
    purchases: array(object({ id: uuid })),
    rewards: array(object({ id: uuid })),
    previous_cards: array(
      object({
        card_id: uuid,
        status: enumeration('active', 'closed'),
        joined_at: date,
        closed_at: nullable(date),
      }),
    ),
  }),
  TransferPermissionInput: object({
    can_transfer_cards: { type: 'boolean' },
  }),
  TransferPermission: object({
    id: uuid,
    can_transfer_cards: { type: 'boolean' },
  }),
  CustomerCard: object({
    id: uuid,
    membership_id: uuid,
    program_id: uuid,
    restaurant_id: uuid,
    restaurant_name: string(),
    program_name: string(),
    status: enumeration('active', 'blocked', 'closed'),
    version: integer(),
    balance: integer(),
    target: integer(1),
    cycle: nullable(
      object({
        id: uuid,
        number: integer(1),
        state: enumeration('collecting', 'reward_available', 'redeemed'),
        stamps: integer(),
        target: integer(1),
      }),
    ),
    rewards: array(ref('RewardSummary')),
    program: ref('PublicProgramSnapshot'),
  }),
  RewardSummary: object({
    id: uuid,
    status: enumeration('available', 'redeemed', 'cancelled'),
    description: string(),
    accounting_mode: enumeration('legacy_debited', 'debit_on_redemption'),
    earned_at: date,
    redeemed_at: nullable(date),
    voucher: nullable(object({ token, expires_at: nullable(date) })),
    whatsapp_url: nullable({ ...string(4096), format: 'uri' }),
  }),
  CardQr: object({
    card_id: uuid,
    restaurant_id: uuid,
    purpose: { type: 'string', const: 'card' },
    token: cardQrToken,
    rotates_at: date,
    expires_at: date,
  }),
  CardEvent: object({
    event_id: uuid,
    card_id: uuid,
    version: integer(),
    type: enumeration(
      'purchase.recorded',
      'reward.available',
      'reward.redeemed',
      'card.changed',
    ),
  }),
  CardSubscription: object(
    {
      type: { type: 'string', const: 'subscribe' },
      card_id: uuid,
      last_version: integer(),
    },
    ['type', 'card_id'],
  ),
  VoucherView: object({
    reward_id: uuid,
    card_id: uuid,
    purpose: { type: 'string', const: 'reward' },
    token,
    expires_at: nullable(date),
  }),
  OperatorScanInput: object({
    restaurant_id: uuid,
    purpose: enumeration('card', 'reward'),
    token: scanToken,
  }),
  OperatorScan: object({
    purpose: enumeration('card', 'reward'),
    card: object({
      id: uuid,
      program_id: uuid,
      program_name: string(),
      phone_masked: string(32),
      balance: integer(),
      target: integer(1),
      version: integer(),
    }),
    reward: nullable(ref('RewardSummary')),
    locations: array(object({ id: uuid, name: string() })),
    allowed_actions: array(enumeration('purchase', 'redeem', 'resend')),
  }),
  PurchaseInput: object(
    {
      restaurant_id: uuid,
      token: cardQrToken,
      sale_reference: string(100),
      location_id: uuid,
    },
    ['restaurant_id', 'token'],
  ),
  PurchaseResult: object({
    purchase: object({
      id: uuid,
      card_id: uuid,
      sale_reference: string(100),
      stamps_earned: { type: 'integer', const: 1 },
      created_at: date,
    }),
    card: ref('CustomerCard'),
    reward: nullable(ref('RewardSummary')),
    version: integer(),
    event_id: uuid,
  }),
  RedemptionInput: object(
    {
      restaurant_id: uuid,
      token,
      confirm: { type: 'boolean', const: true },
      location_id: uuid,
    },
    ['restaurant_id', 'token', 'confirm'],
  ),
  RedemptionResult: object({
    redemption: object({
      id: uuid,
      reward_id: uuid,
      card_id: uuid,
      redeemed_at: date,
    }),
    card: ref('CustomerCard'),
    version: integer(),
    event_id: uuid,
  }),
  OperatorResendInput: object({ restaurant_id: uuid }),
  DeliveryTask: object({
    reward_id: uuid,
    token,
    expires_at: nullable(date),
    whatsapp_url: { ...string(4096), format: 'uri' },
  }),
  OperatorInvitationInput: object({
    email: { ...string(), format: 'email' },
    phone,
    country,
  }),
  OperatorAcceptanceInput: object({ token }),
  OperatorMembershipPatch: object({
    status: enumeration('suspended', 'disabled'),
  }),
  OperatorInvitation: object({
    id: uuid,
    restaurant_id: uuid,
    email: { ...string(), format: 'email' },
    phone_masked: string(32),
    status: enumeration('pending', 'accepted', 'revoked', 'expired'),
    expires_at: date,
    whatsapp_url: nullable({ ...string(4096), format: 'uri' }),
  }),
  OperatorInvitationCreated: object({
    invitation: ref('OperatorInvitation'),
    token,
    whatsapp_url: nullable({ ...string(4096), format: 'uri' }),
  }),
  OperatorMembership: object({
    id: uuid,
    restaurant_id: uuid,
    user_id: uuid,
    email: nullable({ ...string(), format: 'email' }),
    phone_masked: nullable(string(32)),
    status: enumeration('active', 'suspended', 'disabled'),
    joined_at: date,
    ended_at: nullable(date),
  }),
  Branch: object({
    id: uuid,
    name: string(),
    address: string(500),
    physical_point: nullable(string()),
    status: enumeration('active', 'inactive'),
    employees: integer(),
  }),
  BranchCreateInput: object(
    {
      name: string(),
      address: string(500),
      physical_point: nullable(string()),
    },
    ['name', 'address'],
  ),
  StaffMember: object({
    id: uuid,
    user_id: uuid,
    full_name: nullable(string()),
    email: nullable({ ...string(), format: 'email' }),
    status: enumeration('active', 'suspended', 'disabled'),
    must_change_password: { type: 'boolean' },
    can_transfer_cards: { type: 'boolean' },
    locations: array(object({ id: uuid, name: string() })),
  }),
  StaffCreateInput: object(
    {
      email: { ...string(), format: 'email' },
      full_name: string(),
      location_ids: { type: 'array', items: uuid, minItems: 1, maxItems: 50 },
      password: string(128, 8),
    },
    ['email', 'full_name', 'location_ids'],
  ),
  StaffCreated: object({
    employee_id: uuid,
    email: { ...string(), format: 'email' },
    temporary_password: nullable(string(128)),
    existing_account: { type: 'boolean' },
  }),
  StaffLocationsInput: object({
    location_ids: { type: 'array', items: uuid, minItems: 1, maxItems: 50 },
  }),
  StaffLocations: object({ employee_id: uuid, location_ids: array(uuid) }),
  BranchInvitationInput: object(
    {
      expires_in_hours: { type: 'integer', minimum: 1, maximum: 720 },
      max_uses: { type: 'integer', minimum: 1, maximum: 50 },
    },
    [],
  ),
  BranchInvitationCreated: object({
    id: uuid,
    token: string(128),
    url: string(2048),
    expires_at: date,
    max_uses: integer(1),
    uses: integer(),
    state: enumeration('valid', 'expired', 'revoked', 'exhausted'),
    location_id: uuid,
    location_name: string(),
  }),
  BranchInvitation: object({
    id: uuid,
    location_id: uuid,
    location_name: string(),
    expires_at: date,
    max_uses: integer(1),
    uses: integer(),
    created_at: date,
    state: enumeration('valid', 'expired', 'revoked', 'exhausted'),
  }),
  BranchInvitationRevoked: object({
    id: uuid,
    state: { type: 'string', const: 'revoked' },
  }),
  StaffInvitationTokenInput: object({ token: string(128, 20) }),
  StaffInvitationPreview: object({
    restaurant_name: string(),
    location_name: string(),
    expires_at: date,
  }),
  StaffInvitationAccepted: object({
    restaurant_id: uuid,
    restaurant_name: string(),
    location_id: uuid,
    location_name: string(),
    employee_id: uuid,
  }),
  RestaurantCreate: establishedSchemas.RestaurantCreate!,
  RestaurantPatch: establishedSchemas.RestaurantPatch!,
  ProgramCreate: establishedSchemas.ProgramCreate!,
  ProgramPatch: establishedSchemas.ProgramPatch!,
  Program: establishedSchemas.Program!,
  Restaurant: object({
    id: uuid,
    name: string(),
    email: nullable({ ...string(), format: 'email' }),
    phone: nullable(string(20)),
    status: enumeration('active', 'suspended'),
    created_at: date,
    updated_at: date,
    access: object({
      is_owner: { type: 'boolean' },
      can_operate: { type: 'boolean' },
    }),
  }),
};

interface Operation {
  method: 'get' | 'post' | 'delete' | 'patch';
  path: string;
  id: string;
  summary: string;
  input?: string;
  output?: string;
  auth?: 'public' | 'device' | 'operator' | 'owner' | 'account';
  status?: number;
  list?: boolean;
  retry?: boolean;
  decisions?: string[];
  existing?: boolean;
  alternate200?: boolean;
  websocket?: boolean;
  setsCookie?: boolean;
}

const responseHeaders: Schema = {
  'X-Request-Id': { schema: string(64) },
  'Cache-Control': { schema: { type: 'string', const: 'no-store' } },
};
const jsonResponse = (schema: Schema, description: string): Schema => ({
  description,
  headers: responseHeaders,
  content: { 'application/json': { schema } },
});
const paths: Record<string, Record<string, Schema>> = {};
function operation(options: Operation) {
  const parameters: Schema[] = [
    {
      name: 'X-Request-Id',
      in: 'header',
      required: false,
      schema: { ...string(64), pattern: '^[A-Za-z0-9_-]+$' },
    },
  ];
  for (const match of options.path.matchAll(/\{([^}]+)\}/g))
    parameters.push({
      name: match[1],
      in: 'path',
      required: true,
      schema: match[1] === 'code' ? publicCode : uuid,
    });
  if (options.method !== 'get' || options.websocket)
    parameters.push({
      name: 'Origin',
      in: 'header',
      required: true,
      schema: { type: 'string', format: 'uri' },
      description:
        'Debe coincidir exactamente con el origen configurado; no autoriza por sí solo.',
    });
  if (options.retry)
    parameters.push({
      name: 'Idempotency-Key',
      in: 'header',
      required: true,
      schema: { ...string(128), pattern: '^[A-Za-z0-9_-]+$' },
      description:
        'Reutilizar en reintentos del mismo comando; revalidar actor antes del replay.',
    });
  if (options.list)
    parameters.push(
      { name: 'cursor', in: 'query', required: false, schema: uuid },
      {
        name: 'limit',
        in: 'query',
        required: false,
        schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
    );
  const success = options.output
    ? jsonResponse(
        options.list
          ? object({
              data: array(ref(options.output)),
              next_cursor: nullable(uuid),
            })
          : object({ data: ref(options.output) }),
        options.summary,
      )
    : { description: options.summary, headers: responseHeaders };
  if (options.setsCookie)
    success.headers = {
      ...responseHeaders,
      'Set-Cookie': {
        schema: string(1024),
        description:
          'Cookie opaca HttpOnly de cliente; nunca contiene teléfono ni saldo.',
      },
    };
  const responses: Record<string, Schema> = {
    [options.status ?? 200]: success,
  };
  if (options.alternate200)
    responses['200'] = jsonResponse(
      object({ data: ref(options.output as string) }),
      'Inscripción existente, sin duplicación ni sello.',
    );
  for (const code of [400, 401, 403, 404, 409, 413, 429, 500, 503]) {
    if (
      code === 401 &&
      (options.auth === 'public' || options.auth === 'device')
    )
      continue;
    const response = jsonResponse(
      ref('Error'),
      'Error sin efecto comercial no confirmado.',
    );
    if (code === 429)
      response.headers = {
        ...responseHeaders,
        'Retry-After': {
          schema: integer(1),
          description: 'Segundos hasta nuevo intento.',
        },
      };
    responses[code] = response;
  }
  const entry: Schema = {
    operationId: options.id,
    summary: options.summary,
    parameters,
    responses,
    security:
      options.auth === 'public'
        ? []
        : options.auth === 'device'
          ? // NEXT-006: sin sesión (alta/transferencia) o con la del dispositivo.
            [{}, { customerSession: [] }]
          : options.auth
            ? [{ bearerAuth: [] }, { staffSession: [] }]
            : [{ customerSession: [] }],
    'x-implementation': 'mounted',
    'x-authorization': options.auth ?? 'customer',
    'x-decision-dependencies': options.decisions ?? [],
  };
  if (options.existing) entry['x-existing-route'] = true;
  if (options.input)
    entry.requestBody = {
      required: true,
      content: { 'application/json': { schema: ref(options.input) } },
    };
  if (options.websocket)
    entry['x-websocket'] = {
      incoming: ref('CardSubscription'),
      event: ref('CardEvent'),
      specification: 'NEXT-004',
      description:
        'Upgrade privado, solo suscripción/lectura. Nunca muta saldo.',
    };
  paths[options.path] ??= {};
  paths[options.path]![options.method] = entry;
}

operation({
  method: 'get',
  path: '/api/v1/public/programs/{code}',
  id: 'nextPublicProgram',
  summary: 'Programa público sin inscripción ni sello',
  auth: 'public',
  output: 'PublicProgram',
  existing: true,
});
operation({
  method: 'get',
  path: '/api/v1/customer/session',
  id: 'customerSession',
  summary: 'Leer la sesión actual sin exponer el teléfono completo',
  output: 'CustomerSessionView',
});
operation({
  method: 'post',
  path: '/api/v1/customer/enrollments',
  id: 'enrollCustomer',
  summary:
    'Alta por teléfono (201, emite sesión del dispositivo) o tarjeta ya ligada al dispositivo (200). 409 CARD_ALREADY_ACTIVE sin datos de la tarjeta.',
  auth: 'device',
  input: 'CustomerEnrollmentInput',
  output: 'CustomerEnrollmentResult',
  status: 201,
  alternate200: true,
  setsCookie: true,
  decisions: ['D-01', 'D-05'],
});
operation({
  method: 'post',
  path: '/api/v1/customer/cards/{cardId}/close',
  id: 'closeCustomerCard',
  summary:
    'Salir del programa: tarjeta CERRADA, sellos y premios pendientes perdidos, sesión revocada; el historial se conserva',
  input: 'CardCloseInput',
  output: 'CardCloseResult',
  setsCookie: true,
  decisions: ['D-01'],
});
operation({
  method: 'post',
  path: '/api/v1/customer/transfers/claim',
  id: 'claimCardTransfer',
  summary:
    'Consumir el QR de renovación (un uso, 10 min): pasa la tarjeta activa a este celular (y al número nuevo si se pidió) o, si estaba cerrada, crea una tarjeta nueva desde cero',
  auth: 'device',
  input: 'TransferClaimInput',
  output: 'TransferClaimResult',
  status: 201,
  setsCookie: true,
  decisions: ['D-01'],
});
operation({
  method: 'get',
  path: '/api/v1/restaurants/{restaurantId}/cards',
  id: 'restaurantCards',
  summary:
    'Tarjetas activas y cerradas en su periodo de gracia (10 días, `purge_at`) para dueño y empleados; teléfono enmascarado',
  auth: 'owner',
  output: 'RestaurantCardSummary',
  list: true,
  decisions: ['D-01'],
});
operation({
  method: 'get',
  path: '/api/v1/restaurants/{restaurantId}/cards/{cardId}',
  id: 'restaurantCard',
  summary: 'Detalle con teléfono completo, historial y tarjetas anteriores',
  auth: 'owner',
  output: 'RestaurantCardDetail',
  decisions: ['D-01'],
});
operation({
  method: 'post',
  path: '/api/v1/restaurants/{restaurantId}/cards/{cardId}/transfers',
  id: 'createCardTransfer',
  summary:
    'Renovar tarjeta: QR de un solo uso (10 min) para pasar la tarjeta activa a otro celular y, opcionalmente, a un número nuevo. Dueño o empleado activo',
  auth: 'owner',
  input: 'CardRenewalInput',
  output: 'CardTransfer',
  status: 201,
  decisions: ['D-01'],
});
operation({
  method: 'patch',
  path: '/api/v1/restaurants/{restaurantId}/employees/{targetId}/transfer-permission',
  id: 'setTransferPermission',
  summary: 'Conceder o retirar a un empleado el permiso de transferir tarjetas',
  auth: 'owner',
  input: 'TransferPermissionInput',
  output: 'TransferPermission',
  decisions: ['D-01', 'D-02'],
});
operation({
  method: 'get',
  path: '/api/v1/customer/cards',
  id: 'customerCards',
  summary: 'Tarjetas propias',
  output: 'CustomerCard',
  list: true,
});
operation({
  method: 'get',
  path: '/api/v1/customer/cards/{cardId}',
  id: 'customerCard',
  summary: 'Saldo y beneficios canónicos de una tarjeta propia',
  output: 'CustomerCard',
});
operation({
  method: 'get',
  path: '/api/v1/customer/cards/{cardId}/qr',
  id: 'customerCardQr',
  summary: 'QR de identificación de tarjeta',
  output: 'CardQr',
});
operation({
  method: 'get',
  path: '/api/v1/customer/rewards/{rewardId}/voucher',
  id: 'customerRewardVoucher',
  summary: 'Comprobante de un premio propio disponible',
  output: 'VoucherView',
});
operation({
  method: 'post',
  path: '/api/v1/customer/rewards/{rewardId}/voucher/reissue',
  id: 'reissueCustomerRewardVoucher',
  summary: 'Revocar QR anterior y reemitir el mismo beneficio',
  input: 'Empty',
  output: 'VoucherView',
  retry: true,
});
operation({
  method: 'get',
  path: '/api/v1/customer/events',
  id: 'customerEvents',
  summary: 'Canal privado de notificaciones persistidas',
  status: 101,
  websocket: true,
});
operation({
  method: 'post',
  path: '/api/v1/operator/scans',
  id: 'operatorScan',
  summary: 'Leer QR con propósito sin registrar compra o entrega',
  auth: 'operator',
  input: 'OperatorScanInput',
  output: 'OperatorScan',
});
operation({
  method: 'post',
  path: '/api/v1/operator/purchases',
  id: 'operatorPurchase',
  summary: 'Confirmar compra real y sumar exactamente un sello',
  auth: 'operator',
  input: 'PurchaseInput',
  output: 'PurchaseResult',
  status: 201,
  retry: true,
  decisions: ['D-03'],
});
operation({
  method: 'post',
  path: '/api/v1/operator/redemptions',
  id: 'operatorRedemption',
  summary: 'Confirmar entrega y consumir comprobante una vez',
  auth: 'operator',
  input: 'RedemptionInput',
  output: 'RedemptionResult',
  status: 201,
  retry: true,
  decisions: ['D-03'],
});
operation({
  method: 'post',
  path: '/api/v1/operator/rewards/{rewardId}/resend',
  id: 'resendOperatorReward',
  summary: 'Reenviar al titular verificado sin elegir destinatario',
  auth: 'operator',
  input: 'OperatorResendInput',
  output: 'DeliveryTask',
  status: 202,
  decisions: ['D-04'],
});
operation({
  method: 'post',
  path: '/api/v1/restaurants/{restaurantId}/invitations',
  id: 'inviteOperator',
  summary: 'Propietario invita operador sin asignar rol',
  auth: 'owner',
  input: 'OperatorInvitationInput',
  output: 'OperatorInvitationCreated',
  status: 201,
  decisions: ['D-02'],
});
operation({
  method: 'get',
  path: '/api/v1/restaurants/{restaurantId}/invitations',
  id: 'operatorInvitations',
  summary: 'Propietario consulta invitaciones de su negocio',
  auth: 'owner',
  output: 'OperatorInvitation',
  list: true,
  decisions: ['D-02'],
});
operation({
  method: 'post',
  path: '/api/v1/restaurants/{restaurantId}/invitations/{targetId}/revoke',
  id: 'revokeOperatorInvitation',
  summary: 'Propietario revoca invitación conservando historial',
  auth: 'owner',
  input: 'Empty',
  output: 'OperatorInvitation',
  decisions: ['D-02'],
});
operation({
  method: 'post',
  path: '/api/v1/invitations/accept',
  id: 'acceptOperatorInvitation',
  summary: 'Consumir invitación con la cuenta autenticada del correo invitado',
  auth: 'account',
  input: 'OperatorAcceptanceInput',
  output: 'OperatorMembership',
  decisions: ['D-02'],
});
operation({
  method: 'get',
  path: '/api/v1/restaurants/{restaurantId}/employees',
  id: 'operatorMemberships',
  summary: 'Vínculos de operadores del restaurante propio',
  auth: 'owner',
  output: 'OperatorMembership',
  list: true,
  decisions: ['D-02'],
});
operation({
  method: 'patch',
  path: '/api/v1/restaurants/{restaurantId}/employees/{targetId}',
  id: 'revokeOperatorMembership',
  summary: 'Suspender o desactivar acceso de operador',
  auth: 'owner',
  input: 'OperatorMembershipPatch',
  output: 'OperatorMembership',
  decisions: ['D-02'],
});
operation({
  method: 'post',
  path: '/api/v1/restaurants',
  id: 'createOwnedRestaurant',
  summary:
    'Crear negocio con propietario directo y sin permiso implícito de caja',
  auth: 'account',
  input: 'RestaurantCreate',
  output: 'Restaurant',
  status: 201,
  retry: true,
});
operation({
  method: 'get',
  path: '/api/v1/restaurants',
  id: 'accessibleRestaurants',
  summary: 'Restaurantes propios o vinculados con acceso calculado servidor',
  auth: 'account',
  output: 'Restaurant',
  list: true,
});
operation({
  method: 'get',
  path: '/api/v1/restaurants/{restaurantId}',
  id: 'accessibleRestaurant',
  summary: 'Contexto de restaurante autorizado',
  auth: 'account',
  output: 'Restaurant',
});
operation({
  method: 'patch',
  path: '/api/v1/restaurants/{restaurantId}',
  id: 'updateOwnedRestaurant',
  summary: 'Propietario actualiza su negocio',
  auth: 'owner',
  input: 'RestaurantPatch',
  output: 'Restaurant',
  retry: true,
});
operation({
  method: 'post',
  path: '/api/v1/restaurants/{id}/programs',
  id: 'createOwnedProgram',
  summary: 'Propietario define programa y premio',
  auth: 'owner',
  input: 'ProgramCreate',
  output: 'Program',
  status: 201,
  retry: true,
  decisions: ['D-05'],
});
operation({
  method: 'get',
  path: '/api/v1/restaurants/{id}/programs',
  id: 'ownedPrograms',
  summary: 'Programas propios conservando históricos',
  auth: 'owner',
  output: 'Program',
  list: true,
});
operation({
  method: 'get',
  path: '/api/v1/restaurants/{id}/programs/{programId}',
  id: 'ownedProgram',
  summary: 'Programa y diseño del propietario',
  auth: 'owner',
  output: 'Program',
});
operation({
  method: 'patch',
  path: '/api/v1/restaurants/{id}/programs/{programId}',
  id: 'updateOwnedProgram',
  summary:
    'Personalizar y publicar conservando código público y condiciones bloqueadas',
  auth: 'owner',
  input: 'ProgramPatch',
  output: 'Program',
  retry: true,
});

const BR = '/api/v1/restaurants/{restaurantId}';
operation({
  method: 'get',
  path: `${BR}/branches`,
  id: 'listBranches',
  summary: 'Sucursales del restaurante propio',
  auth: 'owner',
  output: 'Branch',
});
operation({
  method: 'post',
  path: `${BR}/branches`,
  id: 'createBranch',
  summary: 'Crear sucursal (solo dueño)',
  auth: 'owner',
  input: 'BranchCreateInput',
  output: 'Branch',
  status: 201,
});
operation({
  method: 'get',
  path: `${BR}/staff`,
  id: 'listStaff',
  summary: 'Empleados con sus sucursales',
  auth: 'owner',
  output: 'StaffMember',
});
operation({
  method: 'post',
  path: `${BR}/staff`,
  id: 'createStaff',
  summary:
    'Alta manual de empleado con contraseña temporal mostrada una sola vez',
  auth: 'owner',
  input: 'StaffCreateInput',
  output: 'StaffCreated',
  status: 201,
});
operation({
  method: 'patch',
  path: `${BR}/staff/{targetId}/locations`,
  id: 'setStaffLocations',
  summary: 'Reasignar sucursales de un empleado',
  auth: 'owner',
  input: 'StaffLocationsInput',
  output: 'StaffLocations',
});
operation({
  method: 'post',
  path: `${BR}/branches/{targetId}/invitations`,
  id: 'createBranchInvitation',
  summary: 'QR de invitación por sucursal con vencimiento y límite de usos',
  auth: 'owner',
  input: 'BranchInvitationInput',
  output: 'BranchInvitationCreated',
  status: 201,
});
operation({
  method: 'get',
  path: `${BR}/branch-invitations`,
  id: 'listBranchInvitations',
  summary: 'Invitaciones por sucursal con su estado',
  auth: 'owner',
  output: 'BranchInvitation',
});
operation({
  method: 'post',
  path: `${BR}/branch-invitations/{targetId}/renew`,
  id: 'renewBranchInvitation',
  summary: 'Renovar: revoca la invitación y emite otra con los mismos límites',
  auth: 'owner',
  input: 'Empty',
  output: 'BranchInvitationCreated',
  status: 201,
});
operation({
  method: 'post',
  path: `${BR}/branch-invitations/{targetId}/revoke`,
  id: 'revokeBranchInvitation',
  summary: 'Revocar invitación por sucursal',
  auth: 'owner',
  input: 'Empty',
  output: 'BranchInvitationRevoked',
});
operation({
  method: 'post',
  path: '/api/v1/staff-invitations/preview',
  id: 'previewStaffInvitation',
  summary: 'Vista pública mínima de una invitación (token en el cuerpo)',
  auth: 'public',
  input: 'StaffInvitationTokenInput',
  output: 'StaffInvitationPreview',
});
operation({
  method: 'post',
  path: '/api/v1/staff-invitations/accept',
  id: 'acceptStaffInvitation',
  summary: 'Aceptar invitación con la cuenta autenticada; cuenta un uso',
  auth: 'account',
  input: 'StaffInvitationTokenInput',
  output: 'StaffInvitationAccepted',
  status: 201,
});

export const nextOpenApiDocument: Record<string, unknown> = {
  openapi: '3.1.0',
  info: {
    title: 'Loyalty Next API',
    version: '2.0.0',
    description:
      'Contratos NEXT-001–004 alineados con D-01–D-05 y los handlers montados. La disponibilidad externa de WhatsApp no está acreditada.',
  },
  servers: [{ url: '/', description: 'Mismo origen HTTPS' }],
  paths,
  components: {
    securitySchemes: {
      customerSession: {
        type: 'apiKey',
        in: 'cookie',
        name: '__Host-loyalty_customer',
        description:
          'Token opaco de cliente. HTTP local explícito usa loyalty_customer_dev.',
      },
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Cuenta de personal verificada mediante Supabase Auth.',
      },
      staffSession: {
        type: 'apiKey',
        in: 'cookie',
        name: '__Host-loyalty-access',
        description:
          'Cookie de cuenta de personal; nunca sustituye la sesión cliente.',
      },
    },
    schemas,
  },
};
