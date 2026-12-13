# CLAUDE.md — contexto rápido

Fuente de contexto para agentes. Leer esto en lugar de explorar el repo. Reglas completas e historial: `AGENTS.md` (decisiones D-01–D-09, revisión 2026-11-27). Actualizar este archivo al cerrar cada fase.

## Producto
Fidelización con tarjetas virtuales de sellos para restaurantes, mobile-first. Admin (dueño) gestiona sucursales, empleados y programa; empleado solo escanea; cliente acumula sellos y canjea premios.

## Stack (no cambiar)
TanStack Start + React + TanStack Router/Query, shadcn/Radix + Tailwind, Nitro/Node (un solo proceso UI+API), Drizzle ORM + PostgreSQL 17 (Supabase solo como BD), Vitest, Biome, WebSocket propio con outbox. Node 24.18.1 / npm 12.1.0, workspace npm (`backend/`).

## Estructura
- `src/routes` rutas TanStack (`cards`, `scan`, `reward`, `join.$code`, `invite.$token`, `app`, `auth`, `api.*`); `src/features` pantallas; `src/components`; `src/lib` (api, realtime); `src/server` (cookie cliente, eventos, realtime).
- `server/routes/api/v1` rutas Nitro.
- `backend/src/{domain,application,infrastructure,presentation/http}` núcleo; flujo nuevo en `application/next.ts`, `infrastructure/next-repository.ts`, `presentation/http/next-routes.ts`, `next-openapi.ts`.
- `backend/db/schema.ts` esquema; `backend/drizzle/0000–0006` migraciones (no reescribir aplicadas).
- `backend/docs/specs` specs (NEXT-001…007 vigentes), `backend/docs/business-rules.md` reglas BR.
- Tests: `tests/{ui,server,realtime}`, `backend/tests/{unit,integration,e2e,tooling}`.

## Modelo de datos (30 tablas)
Negocio: `restaurants`, `locations` (sucursales), `loyalty_programs`. Personal: `users`, `restaurant_employees`, `operator_invitations` (`roles`, `invitations` heredadas → retirar en P9). Cliente: `customers` (solo teléfono E.164), `customer_sessions` (hash de cookie), `memberships`, `loyalty_cards`. Contabilidad: `purchases`, `loyalty_ledger_entries`, `loyalty_cycles`, `rewards`, `reward_purchase_allocations`, `reward_vouchers`, `reward_deliveries`. Control: `idempotency_records`, `audit_events`, `card_events_outbox`, `customer_event_leases`, `closure_consents`, `enrollment_attempts`. Transferencia: `card_transfers`. Staff: `staff_sessions`, `employee_locations`, `branch_invitations`. Migraciones hasta `0010`.

## Reglas de negocio (no negociables)
1. Cliente = solo teléfono (sin contraseña ni otros datos). El teléfono CREA la tarjeta y no la abre (NEXT-006): un número con tarjeta activa → 409 sin datos. La sesión del dispositivo (cookie de 400 días) está ligada a una tarjeta y no hay logout. 5 altas/hora por IP y dispositivo. «Salir del programa» la cierra y pierde sellos y premios. Cambio de celular: transferencia con QR de un solo uso (10 min) desde el admin o un empleado con `can_transfer_cards`.
2. Admin/empleado: correo + contraseña local (AUTH-LOCAL-001, `backend/src/infrastructure/local-auth.ts`, `AUTH_PROVIDER=local` por defecto). Hash scrypt y tabla `staff_sessions` con hashes de tokens; refresh que rota; 10 fallos/15 min por correo; `must_change_password` obliga a cambiar la contraseña temporal. Misma ruta `/api/session` (SessionAuth local) y cookie distinta de la del cliente. Roles fijos admin|empleado. Las cuentas antiguas de Supabase sin contraseña local no pueden entrar.
3. Admin (BRANCH-001, `backend/src/infrastructure/branch-repository.ts`, `branch-routes.ts`): crea sucursales (nombre, dirección, `physical_point`) y empleados manuales (contraseña temporal mostrada una vez, `must_change_password`). Emite QRs de invitación por sucursal `/join-staff#token=…` (vencimiento, `max_uses`; renovar = revocar + emitir; estados `valid|expired|revoked|exhausted`). Vínculo empleado↔sucursal en `employee_locations`.
4. Empleado: solo escanea. QR de cliente → +1 sello exacto y automático, sin confirmar (con varias sucursales elige la primera vez y se recuerda); QR de premio → canje. Solo en sus sucursales (`staffLocation`: `location_id` opcional; con varias sucursales debe elegir; sin sucursal → 403). Los fragmentos de QR usan el formato `#token=<token>`.
5. QR de cliente (`backend/src/infrastructure/card-qr.ts`): token HMAC `c1…` de 50 chars que rota cada 60 s y vale la ventana actual y la anterior; el token estático ya no sirve para sellar. Espera entre sellos por cliente y sucursal = `loyalty_programs.stamp_cooldown_minutes` (240 por defecto) → 429 STAMP_COOLDOWN; `STAMP_COOLDOWN_MINUTES` la sobrescribe solo fuera de producción y `TEST_STAMP_COOLDOWN_SECONDS` también en Render (solo pruebas; quitarla al terminar). Idempotencia por `cardId` + transacción. Referencia de ticket opcional y única si existe.
6. Meta completada → premio pendiente y ciclo nuevo en 0 de inmediato (puede haber varios premios). El canje debita el ciclo del premio; el QR del premio es de un solo uso y un segundo canje da 409 «Este premio ya fue usado.».
7. Auditoría de cada intento: actor, instante, sucursal y resultado. Autorización siempre en el servidor.
8. Tiempo real: WebSocket tras el commit; el saldo canónico está en la BD.

## Comandos
- `npm run local` (compila y sirve por HTTP en la LAN con `NODE_ENV=development`; es el que se usa en celulares) · `npm run local:start` (sin recompilar)
- `npm run dev` (solo para programar: en celular tarda más de 1 min; Vite en 0.0.0.0:3000; `PUBLIC_URL` gana sobre `APP_ORIGIN` para los QR) · `npm run dev:https` + `npm run dev:certs` (mkcert, D-08)
- `npm run seed` (opcional, datos de ejemplo; imprime los accesos). La base local empieza vacía: las cuentas se crean desde la app (`PRUEBAS.md`)
- `npm run check` (lint + tipos + unit) · `npm run test:db -- --sequence.shuffle` (PostgreSQL temporal en Docker)
- `npm run build` · `npm run generate` (Drizzle) · `npm run db:check` · `npm run test:browser:production`
- `npm run build:render` (env:check + build + migraciones; lo ejecuta Render) · `npm run migrate:deploy -- --check` (solo lee lo pendiente)
- No usar `drizzle push`, no apuntar los tests al `.env` real y no migrar remoto sin autorización.

## Git
Remoto SSH `git@github.com:jMarlonDev/loyalty-program.git`. `main` ← `develop` ← `feat/<tema>`. Antes de cada funcionalidad: `git checkout develop && git pull`. Push solo de ramas `feat/*` (`git push -u origin feat/<x>`), sin `--force`, sin merges y sin push a develop/main: el usuario hace los PR y merges en GitHub (`https://github.com/jMarlonDev/loyalty-program/compare/develop...feat/<x>?expand=1`). No usar `gh`. Si el push pide passphrase, parar y darle el comando.

## Subagentes
`.claude/agents/` (model: sonnet): `backend-dev`, `ui-dev`, `test-dev`. Pasarles solo los archivos y reglas concretas.

## Fases y estado
- Base `develop` @ `761e962`: NEXT-001 (teléfono, operadores, ciclos, outbox, WS) local; 517 tests DB verdes al 2026-10-19.
- **D-01 / NEXT-006** (2026-11-27): inscripción por teléfono, tarjeta por dispositivo, cierre, reinscripción, admin de tarjetas y transferencia. Ramas `feat/d01-backend` → `feat/d01-tests` → `feat/d01-frontend`. 537 tests DB (semilla 20261019), 236 UI/servidor y 260 unit backend. Las pruebas que dependían del orden se aislaron en ADMIN-SIN-NEGOCIO. Spec `backend/docs/specs/NEXT-006-inscripcion-cliente.md`; manual en `PRUEBAS.md`.
- **AUTH-LOCAL** (`feat/auth-local`): 552 tests DB, 246 UI/servidor y 261 unit.
- **BRANCH** (`feat/sucursales-invitaciones`): 578 tests DB, 256 UI/servidor y 271 unit.
- **SELLOS** (`feat/sellos-cooldown`): 592 tests DB, 263 UI/servidor y 271 unit.
- **LOGIN-QR-MOVIL** (`fix/login-qr-movil`): origen LAN/túnel en dev, errores de login y redirección por rol; seed local; celular y código manual en join-staff; «Sucursal principal» al crear el negocio; QR de inscripción imprimible; `parseCardScan` acepta tokens c1 de 50 chars con cualquier host; móvil (44 px, inputs, escáner con HTTPS/reintento). 595 tests DB y 270 UI/servidor y 271 unit backend.
- **FLUJO-RAPIDO** (`feat/flujo-rapido`, sobre `fix/login-qr-movil`): `/join` con datos del servidor (`src/lib/join-data.ts`) y formulario directo; escaneo = sello; invitación por QR/enlace en Empleados; `/join-staff` pide confirmar si ya hay sesión; assets en gzip/brotli; `/join` y `/cards` no consultan la sesión del personal. `npm run migrate` usa el `.env` raíz (antes `drizzle-kit` tomaba `backend/.env`, remoto). 595 tests DB, 273 UI/servidor y 271 unit.
- **RENDER** (`feat/render-deploy`, 2026-12-09): producción en Render (free, virginia) con `render.yaml` y Supabase por Session pooler 5432 (6543 rechazado: pierde LISTEN). Guía `docs/render.md`. Push a `main` = publicación cuando el CI está en verde; la compilación aplica las migraciones (`backend/scripts/migrate-deploy.ts`), que deben ser compatibles con la versión anterior. IP real por `CF-Connecting-IP` (`src/server/client-address.ts`), TLS verificado con la CA de Supabase, origen por `RENDER_EXTERNAL_URL`. `runtime.ts` se empaqueta dos veces: el runtime se comparte por `globalThis`. `tests/browser` reescrito con cuentas locales y proxy TLS/WSS (`npm run test:browser:production -- --https`). 602 tests DB, 280 UI/servidor y 276 unit.
- **PREMIOS-PC** (`feat/premios-y-pc`, 2026-12-10, NEXT-007): `RewardSummary.redeemed_at`, historial de premios del cliente (`src/features/customer-rewards.tsx`; en PC el QR se abre con «Ver QR»), `/cards` abre directamente la tarjeta de la sesión, sucursal también al entregar, premio usado → 409 al escanear. El de PC vive en `src/styles/{customer,operations,admin}.css` con `@media (min-width: 901px)` y `useDesktop()`. Antes de `test:browser:production` hay que compilar (`npm run build`). 611 tests DB, 309 UI/servidor y 276 unit.
- **ADMIN-SIN-NEGOCIO** (`fix/admin-sin-negocio`, 2026-12-12): una cuenta de personal sin restaurante que entra a `/app` ve el alta del negocio y no la vista de cliente (los clientes solo usan teléfono); sin restaurante se ocultan el selector y el menú. Pruebas aisladas del orden (`--sequence.shuffle`): `seed-local` siembra en `beforeAll`, `customer-events-adapters` usa un cliente por prueba y `next-flow` es un escenario encadenado con `{ shuffle: false }`. `.env` local con el Session pooler (5432): el 6543 no arranca (`backend/src/config.ts`). `develop` quedó atrás de `main`: las ramas salen de `main`. 611 tests DB, 309 UI/servidor y 276 unit.
- **LANDING** (`feat/landing-refactor`, 2026-12-12): rediseño de la portada (`src/features/landing.tsx`, `src/components/landing/*`, `src/styles/landing.css` con tokens bajo `.lp`). Encabezado y hero solo con «Iniciar sesión» (el alta del negocio sigue en `/auth?mode=signup&next=…`); botones `PillButton`/`PillLink` sin flechas; `LoyaltyCardDemo` (sellos animados, confeti propio en canvas sin dependencias, «Simular visita»); `HowItWorksCarousel` (sticky + resorte en ≥ 768 px, scroll-snap en móvil o con movimiento reducido). `AuthProvider` ya no consulta `/api/session` en `/`. Sin dependencias nuevas. 611 tests DB, 311 UI/servidor y 276 unit; E2E de producción en verde.
- **UI-GLASS** (`feat/ui-glass`, 2026-12-12): admin, empleado y cliente al estilo de la portada (redondeado + glass) solo con CSS en `src/styles/theme.css`, importado el último en `__root.tsx`; sin cambios de marcado. Móvil: barra inferior flotante (oculta si solo hay una pestaña), diálogos como hoja inferior ≤ 680 px. PC: barra lateral y superior flotantes, paneles contiguos en dos columnas, listas en cuadrícula. `backdrop-filter` solo en la barra inferior del móvil y el fondo de los diálogos, sin animaciones infinitas (sin GPU, como en el CI, el desenfoque en barras con scroll multiplicaba ×5 el tiempo del E2E); `.table-scroll` es `position: relative` para que los `.sr-only` no ensanchen el móvil. 311 UI/servidor y 276 unit; E2E de producción en verde.
- **ESTILOS** (`feat/refinamiento-estilos`, 2026-12-12): marca «lealtad» sin punto. Barras sólidas a todo el ancho (56 px PC / 52 px móvil, `--nav-h`), sin glass ni islas; menú inferior del móvil navy sólido; sidebar de PC a `100dvh` sticky con la sesión abajo; en móvil la barra del portal es una fila sticky (sesión solo con icono). Acceso a pantalla completa (marca | formulario). Empleados en grilla (`.staff-layout`: lista | invitación y alta). Registro por invitación en card con secciones y `form-grid`. Escáner (`qr-camera.tsx`): visor con marco centrado y controles superpuestos; en ≤ 900 px es `fixed` bajo la barra; «Código a mano» cierra la cámara. Sin «cambiar cámara» (necesitaría lógica). 312 UI/servidor y 276 unit; E2E de producción en verde.
- **Fase 1 (lógica)** pendiente: sucursales/empleados/invitaciones renovables, cooldown 4 h, ticket opcional, reset a 0 + premios múltiples, tests de integración por regla.
- **Fase 2 (QR/tiempo real)** pendiente: HMAC rotativo, QR de premio en la app, WS.
- **Fase 3 (UI mobile-first)** pendiente: solo con la fase 1 en verde. PWA, botón dev «Agregar sello».
- Entrega: seed + `PRUEBAS.md` (1 admin, 2 empleados de sucursales distintas, 3 clientes: nueva, a 1 sello y con premio pendiente).

## HTTPS local con celular (por completar en D-08)
mkcert: `mkcert -install && mkcert <IP-LAN>` y servir Vite con esos certificados; o túnel `cloudflared tunnel --url http://localhost:3000`. Fijar `APP_ORIGIN`/`PUBLIC_URL` a la URL HTTPS. La cámara del celular exige HTTPS.
