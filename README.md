# loyalty-program

Sistema de fidelización para restaurantes: programas por compras, tarjetas digitales con sellos, premios y operaciones auditadas.

## Stack y estructura

Aplicación fullstack **TanStack Start + React**, TanStack Router/Query, componentes **shadcn/ui**, Tailwind CSS y diseño móvil guiado por Impeccable. Un servidor Node sirve la interfaz SSR y los contratos HTTP. PostgreSQL, Drizzle y Supabase Auth conservan las reglas de negocio existentes.

- `src/routes`: páginas y rutas servidor Start.
- `src/features`, `src/components`: interfaces de restaurante y cliente, editor de tarjetas y QR.
- `src/server`: sesión HttpOnly, PKCE, puente API y composición.
- `backend/src`: dominio, casos de uso, persistencia y contratos Web Request/Response.
- `backend/db`, `backend/drizzle`: esquema e historial SQL preservado.
- `tests`: UI, sesiones y navegador; `backend/tests`: dominio, PostgreSQL y HTTP.
- `PRODUCT.md`, `DESIGN.md`: contexto y sistema visual; `docs/migration-harness.md`: integración y evidencia.

## Preparar y ejecutar

Node **24.18.1**, npm **12.1.0**; `.nvmrc` y manifests fijan las versiones. Instalar una sola vez desde la raíz:

```sh
nvm install
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm run env:check
npm run dev
```

Copia `.env.example` a `.env` **solo si no existe** y completa al menos `DATABASE_URL`, `CARD_TOKEN_ENCRYPTION_KEY` (64 hex), `AUTH_PROVIDER=local` y `APP_ORIGIN`/`PUBLIC_URL`. Luego:

```sh
npm run migrate   # aplica las migraciones a la BD de DATABASE_URL
npm run seed      # datos de prueba; idempotente, se niega con NODE_ENV=production
npm run dev       # Vite en 0.0.0.0:3000
```

### Credenciales de prueba (`npm run seed`)

| Rol | Correo | Contraseña | Celular | Sucursal |
|---|---|---|---|---|
| admin (dueño de «Demo Café») | admin@demo.local | Admin123! | +573001000000 | todas |
| empleado | empleado.centro@demo.local | Empleado123! | +573001000001 | Sucursal Centro |
| empleado | empleado.norte@demo.local | Empleado123! | +573001000002 | Sucursal Norte |
| cliente nuevo (0 sellos) | — | — | +573001110001 | — |
| cliente con 3 sellos | — | — | +573001110002 | — |
| cliente con premio pendiente | — | — | +573001110003 | — |

Los clientes no tienen contraseña: su sesión es la cookie del dispositivo. Un número sembrado ya tiene tarjeta activa (409 al reinscribirlo), así que para probar desde un celular inscribe un número nuevo en `/join/<código>` o usa la transferencia por QR. El seed imprime la ruta `/join/<código>` al terminar.

## Probar desde computador y celular en la misma red

`npm run dev` escucha en `0.0.0.0:3000` (`--strictPort`). La cámara del celular exige HTTPS, así que hay dos caminos:

- **mkcert:** `npm run dev:certs` (genera `.cache/certs/dev.pem` y `dev-key.pem` para localhost y la IP LAN), pon en `.env` `PUBLIC_URL=https://<IP-LAN>:3000` y `APP_ORIGIN` igual, ejecuta `npm run dev:https` e instala en el celular la CA de `$(mkcert -CAROOT)/rootCA.pem` (en iOS además actívala en Ajustes › General › Información › Ajustes de confianza de certificados).
- **Túnel:** `npm run dev` y, en otra terminal, `cloudflared tunnel --url http://localhost:3000`; copia la URL `https://….trycloudflare.com` a `PUBLIC_URL` y `APP_ORIGIN` y reinicia `npm run dev`. La URL cambia en cada arranque.

El esquema de `PUBLIC_URL` debe coincidir con el que usas para entrar: si es https y entras por http, las cookies Secure no se guardan. En desarrollo el login también acepta el origen del Host de la petición (la IP LAN); en producción solo `APP_ORIGIN`/`PUBLIC_URL`. Sin HTTPS, el escáner muestra un aviso y permite pegar el código a mano. No configures `NODE_ENV=development` en hosting.

## Vistas y cuentas por rol

El acceso normal `/app` muestra la vista según las pertenencias verificadas: administrador/propietario con gestión completa, empleado con escaneo y registro de sellos, y cliente con sus tarjetas. El empleado no crea restaurantes, sucursales ni programas, ni canjea o cierra tarjetas; la API impone los mismos permisos. El administrador puede invitar y gestionar administradores y empleados, conservando al propietario.

Para crear un negocio nuevo usa **Crear mi programa**; el recorrido explícito conserva `/app?onboarding=business`. Los clientes se registran desde el QR/enlace del programa. El personal se registra y acepta la invitación con el mismo correo verificado. Los roles de personal se asignan por invitación, no por elección libre al registrarse.

Los datos de prueba locales salen de `npm run seed` (ver arriba). `npm run accounts:seed` es el seed heredado de Supabase y no sirve con `AUTH_PROVIDER=local`.

## Móvil, QR y continuidad de sesión

Los QR compartidos usan `APP_ORIGIN`. Con localhost aparece un aviso porque el enlace no funciona fuera del computador. Para abrirlo desde cualquier lugar necesitas desplegar el servidor con HTTPS: [pasos de publicación y configuración](docs/deployment.md#acceso-desde-celulares-fuera-de-la-red-local).

El cliente abre su tarjeta directamente en `/cards?card=...`. El empleado puede escanear desde Operaciones o abrir el QR con la cámara del teléfono; `/scan` conserva la tarjeta durante el acceso y abre el formulario tras validar permisos. Confirmar una compra sigue siendo necesario para sumar un sello. La tarjeta abierta consulta sellos y premios cada diez segundos mientras está visible y permite actualización manual. La sesión se renueva automáticamente; los fallos temporales ofrecen reintento sin fingir cierre.

`npm run env:check -- --public` valida el origen para despliegue; no verifica conexión, DNS ni OAuth. La URL pública todavía no existe en este entorno.

## Verificar

```sh
npm run build
npm run check
npm run test:db
npx playwright install chromium
npm run test:browser:db
npm run test:browser:production  # requiere build previo
npm run test:browser:production -- --https  # TLS local; requiere openssl
npm run db:check
npm run generate
```

`check` incluye formato, tipos y tests de UI/sesión/tooling/unidad. `test:db` ejecuta las suites con PostgreSQL17 temporal. `test:browser:db` levanta DB temporal, proveedor Auth exclusivo de tests y aplicación Start; necesita Docker y Chromium. Ambos retiran sus recursos. El proveedor simulado de tests no sustituye validar Google y correo reales. No se usa la BD del `.env` en pruebas. `--https` genera un certificado temporal y un proxy TLS en loopback; comprueba cookies Secure y QR HTTPS sin publicar datos ni instalar una dependencia de producción. No acredita DNS/TLS público ni cámara física.

## Desplegar

```sh
npm run build
npm run migrate  # modifica DATABASE_URL: revisar destino e historial antes
npm start
```

`npm start` ejecuta `.output/server/index.mjs`; Dockerfile incluye build, job de migración explícito y runner no privilegiado. [Guía de despliegue](docs/deployment.md): variables, Docker, Supabase Auth, salud, verificación y límites. La aplicación no migra la base automáticamente al arrancar.

## Negocio y coordinación

[Contexto canónico](backend/docs/index.md), [reglas de negocio](backend/docs/business-rules.md), [estado y evidencia](backend/docs/development-status.md), [coordinación de migración](docs/migration-harness.md). Leer `AGENTS.md` antes de modificar. El cambio de framework conserva permisos, aislamiento, condiciones fijas, idempotencia y contabilidad. No se ofrecen integraciones Apple/Google Wallet no implementadas.

El lockfile raíz es la única autoridad de instalación. Los commits siguen [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/). No versionar secretos, dependencias o artefactos generados.

Análisis completo de entrega, limitaciones y recorrido manual: [estado y guía de prueba](docs/project-review-2026-10-18.md).
