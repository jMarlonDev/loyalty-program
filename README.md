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
npm run migrate   # aplica las migraciones a la BD del .env raíz
npm run local     # compila y sirve en la red local: úsalo para probar en el celular
npm run dev       # solo para programar (recarga en caliente, sin empaquetar)
```

`npm run dev` envía cientos de archivos sin empaquetar: en un celular con 4G lenta el QR tardó 68 s y 12 MB, frente a 2,2 s y 196 KB con `npm run local`. Con la compilación hecha, `npm run local:start` la vuelve a servir sin recompilar.

### Cuentas de prueba

No hay credenciales predefinidas: la base empieza vacía y cada rol se crea desde la app. El recorrido completo está en [PRUEBAS.md](PRUEBAS.md). `npm run seed` sigue disponible para cargar datos de ejemplo e imprime sus accesos al terminar.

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

El cliente abre su tarjeta directamente en `/cards?card=...`. El empleado puede escanear desde Operaciones o abrir el QR con la cámara del teléfono; `/scan` conserva la tarjeta durante el acceso. Escanear la tarjeta suma el sello sin confirmación; con varias sucursales se pregunta solo la primera vez. La tarjeta abierta consulta sellos y premios cada diez segundos mientras está visible y permite actualización manual. La sesión se renueva automáticamente; los fallos temporales ofrecen reintento sin fingir cierre.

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

`check` incluye formato, tipos y tests de UI/sesión/tooling/unidad. `test:db` ejecuta las suites con PostgreSQL17 temporal. `test:browser:db` levanta DB temporal y la aplicación con cuentas locales; necesita Docker y Chromium. Ambos retiran sus recursos. No se usa la BD del `.env` en pruebas. `--https` genera un certificado temporal y un proxy TLS en loopback; comprueba cookies Secure y QR HTTPS sin publicar datos ni instalar una dependencia de producción. No acredita DNS/TLS público ni cámara física.

## Desplegar

En producción se usa **Render con la base de Supabase**: [guía paso a paso](docs/render.md). Cada push a `main` se publica cuando el CI termina en verde.

Para otro hosting:

```sh
npm run build
npm run migrate  # modifica DATABASE_URL: revisar destino e historial antes
npm start
```

`npm start` ejecuta `.output/server/index.mjs`; Dockerfile incluye build, job de migración explícito y runner no privilegiado. [Guía de despliegue](docs/deployment.md): variables, Docker, Supabase Auth, salud, verificación y límites. La aplicación no migra al arrancar; en Render lo hace la compilación.

## Negocio y coordinación

[Contexto canónico](backend/docs/index.md), [reglas de negocio](backend/docs/business-rules.md), [estado y evidencia](backend/docs/development-status.md), [coordinación de migración](docs/migration-harness.md). Leer `AGENTS.md` antes de modificar. El cambio de framework conserva permisos, aislamiento, condiciones fijas, idempotencia y contabilidad. No se ofrecen integraciones Apple/Google Wallet no implementadas.

El lockfile raíz es la única autoridad de instalación. Los commits siguen [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/). No versionar secretos, dependencias o artefactos generados.

Análisis completo de entrega, limitaciones y recorrido manual: [estado y guía de prueba](docs/project-review-2026-10-18.md).
