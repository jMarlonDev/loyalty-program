# loyalty-program

Tarjetas virtuales de sellos para restaurantes.

## Requisitos

- Node **24.18.1** y npm **12.1.0** (fijados en `.nvmrc`)
- PostgreSQL 17 (local o Supabase)
- Docker (solo para las pruebas)

## Instalación

```sh
nvm install
nvm use
npm install --global npm@12.1.0
npm ci --ignore-scripts --no-audit --no-fund
```

## Configuración

```sh
cp -n .env.example .env   # no sobrescribe un .env existente
```

Completa en `.env` al menos `DATABASE_URL`, `CARD_TOKEN_ENCRYPTION_KEY` (64 caracteres hex), `AUTH_PROVIDER=local` y `APP_ORIGIN`/`PUBLIC_URL`.

```sh
npm run env:check   # valida las variables
npm run migrate     # aplica las migraciones a la BD del .env
npm run seed        # opcional: datos de ejemplo (imprime los accesos)
```

## Ejecutar

```sh
npm run local         # compila y sirve en la red local (úsalo en el celular)
npm run local:start   # vuelve a servir sin recompilar
npm run dev           # desarrollo con recarga en caliente (puerto 3000)
```

La cámara del celular exige HTTPS. Elige una de estas dos opciones:

```sh
# Certificados locales (mkcert); luego PUBLIC_URL=APP_ORIGIN=https://<IP-LAN>:3000
npm run dev:certs
npm run dev:https

# Túnel, con `npm run dev` en otra terminal; copia la URL https://….trycloudflare.com en PUBLIC_URL y APP_ORIGIN
cloudflared tunnel --url http://localhost:3000
```

## Producción

```sh
npm run build
npm run migrate   # ojo: modifica la BD de DATABASE_URL
npm start
```

En Render la compilación ejecuta `npm run build:render` (ver `docs/render.md`).
