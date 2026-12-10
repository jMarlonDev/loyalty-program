# Publicar y operar en Render

Un servicio web de Render sirve la interfaz, la API y el WebSocket con HTTPS. La base de datos es la de Supabase. La configuración está en [`render.yaml`](../render.yaml).

```
git push → GitHub Actions (pruebas) → Render compila y migra → /ready responde → recibe visitas
```

Si fallan las pruebas, la compilación, la migración o `/ready`, sigue funcionando la versión anterior.

## 1. Preparar los dos valores secretos

**`DATABASE_URL`**: en Supabase, abre el proyecto → **Connect** → **Session pooler** y copia la URL. Debe terminar así:

```
…@aws-0-us-east-1.pooler.supabase.com:5432/postgres
```

- El puerto es **5432**. Con el 6543 (Transaction pooler) no hay tiempo real, y la app lo rechaza al compilar.
- La conexión directa (`db.….supabase.co`) usa IPv6 en el plan gratuito. Usa el pooler.
- Cambia `[YOUR-PASSWORD]` por la contraseña de la base. Si tiene símbolos como `@`, `#` o `/`, codifícalos (`@` → `%40`, `#` → `%23`, `/` → `%2F`).

No hace falta añadir `sslmode`: la app siempre verifica el certificado de Supabase.

**`CARD_TOKEN_ENCRYPTION_KEY`**: genera una para producción y guárdala en tu gestor de contraseñas.

```sh
openssl rand -hex 32
```

No la cambies después: los códigos de premios e invitaciones ya emitidos dejarían de funcionar.

## 2. Crear el servicio

1. Entra en <https://dashboard.render.com> con tu cuenta de GitHub.
2. **New → Blueprint** y elige `jMarlonDev/loyalty-program`. Autoriza el acceso al repositorio si lo pide.
3. Render lee `render.yaml` de `main` y pide los dos valores del paso 1.
4. Pulsa **Apply**. La primera compilación tarda unos minutos.
5. Cuando aparezca **Live**, abre la URL `https://….onrender.com` que se ve arriba.

No configures `APP_ORIGIN`, `PORT` ni `NODE_ENV`: Render los define y los QR usan la URL pública automáticamente.

## 3. Comprobar que funciona

| Prueba | Resultado esperado |
| --- | --- |
| `https://TU-URL/ready` | `{"data":{"status":"ready"}}` |
| `https://TU-URL/api/public-config` | `appOrigin` es tu URL con `https://` |
| Crear el negocio y la tarjeta desde la PC | Aparece el QR del local |
| Escanear ese QR con un celular usando datos móviles | Se abre el formulario con el teléfono |
| Entrar como empleado en otro celular → «Escanear QR del cliente» | Pide permiso y abre la cámara |
| Sellar con la tarjeta del cliente abierta | El sello aparece solo, sin recargar |
| En dos celulares con redes distintas, crear tarjetas | El límite de 5 altas por hora es de cada red, no común |

El recorrido completo está en [PRUEBAS.md](../PRUEBAS.md). Los QR impresos o enviados desde tu red local no sirven: genera los nuevos en producción.

### Empezar con la base limpia (opcional)

La base tiene datos de pruebas anteriores. Los correos de esas cuentas aparecen como «ya registrados» y no pueden entrar, porque se crearon con el acceso antiguo. **Esto borra todos los datos del negocio y no se puede deshacer.** Haz antes una [copia](#copias-de-seguridad) y ejecútalo en Supabase → SQL Editor:

```sql
TRUNCATE public.users, public.restaurants, public.customers, public.roles,
  public.card_events_outbox, public.enrollment_attempts,
  public.idempotency_records, public.audit_events,
  public.customer_event_leases CASCADE;
```

### Probar sin esperar 4 horas entre sellos

1. Render → tu servicio → **Environment** → añade `TEST_STAMP_COOLDOWN_SECONDS` con el valor `8` (segundos, de 1 a 3600).
2. Guarda con **Save and deploy**. En **Logs** aparece «MODO DE PRUEBA».
3. Al terminar, **borra la variable** y guarda otra vez: vuelven las 4 horas.

Se aplica a todos los restaurantes a la vez, así que no la dejes puesta con clientes reales. `STAMP_COOLDOWN_MINUTES` es solo para desarrollo y en Render se ignora.

## 4. Publicar mejoras

```sh
git checkout develop && git pull
git checkout -b feat/mi-mejora
# …cambios…
npm run check && npm run test:db
git push -u origin feat/mi-mejora
```

1. Abre el PR en GitHub y espera a que las pruebas estén en verde.
2. Únelo a `develop` y después `develop` a `main`.
3. Render publica `main` solo cuando sus pruebas terminan bien.
4. Mira **Events** y **Logs** en Render y repite las pruebas del paso 3 que toque tu cambio.

Nunca edites directamente en `main`: cada push a esa rama es una publicación.

### Cambios en la base de datos

Crea la migración con `npm run generate` y súbela con el código. Se aplica en cada despliegue, en una sola transacción. Para ver qué hay pendiente sin cambiar nada: `npm run migrate:deploy -- --check`.

La versión anterior sigue atendiendo mientras se migra, así que la migración no puede romperla. Añade primero columnas y tablas; elimina o renombra en un despliegue posterior, cuando ningún código las use.

### Volver atrás

Render → **Events** → despliegue anterior → **Rollback**. El plan gratuito guarda los dos últimos. El rollback desactiva los despliegues automáticos (reactívalos en **Settings**) y no deshace migraciones.

## 5. Operación

### Copias de seguridad

El plan gratuito de Supabase no incluye copias automáticas. Haz una antes de cada migración y de forma periódica:

```sh
docker run --rm postgres:17 pg_dump "URL_DEL_SESSION_POOLER" \
  --schema=public --schema=drizzle --format=custom > copia-$(date +%F).dump
```

Contiene teléfonos y correos: guárdala en un lugar privado, fuera del repositorio.

### Límites de los planes gratuitos

- **Render** duerme el servicio tras 15 minutos sin visitas y la siguiente tarda cerca de un minuto. Sirve para probar, no para una caja con clientes. Para evitarlo, cambia `plan: free` por `plan: 0.5c-512mb` en `render.yaml`.
- **Render** da 750 horas al mes por espacio de trabajo: alcanzan para un servicio.
- **Supabase** pausa el proyecto tras una semana sin actividad. Se reactiva desde su panel.

### Dominio propio

1. Render → **Settings → Custom Domains** y crea los registros DNS que indica. El certificado HTTPS es automático.
2. En **Environment** añade `APP_ORIGIN=https://tu-dominio`, sin barra final.

Las cookies pertenecen a un dominio. Al cambiarlo, los clientes pierden el acceso a su tarjeta en el celular y necesitan una transferencia. Define el dominio definitivo antes de tener clientes reales.

### Ambiente de pruebas separado (recomendado con clientes reales)

Crea otro proyecto de Supabase y otro servicio en Render con la rama `develop`, su propia `DATABASE_URL` y su propia clave. No compartas la base de producción: el servicio de pruebas aplicaría sus migraciones en ella.

## Si algo falla

| Mensaje | Solución |
| --- | --- |
| `Faltan variables: …` al compilar | Añádelas en **Environment** y pulsa **Manual Deploy**. |
| `DATABASE_URL (en Supabase usa «Session pooler»…)` | La URL tiene el puerto 6543. Usa la de **Session pooler**. |
| `password authentication failed` | Revisa la contraseña y codifica sus símbolos. |
| `No se pudo migrar: …ENETUNREACH` o `ENOTFOUND` | Estás usando la conexión directa. Cambia al **Session pooler**. |
| `max clients reached` | Otro programa ocupa el pooler (por ejemplo, tu PC). Ciérralo o baja `DB_POOL_MAX`. |
| «Origen de solicitud no permitido» | Entra por la URL de `appOrigin`, la que muestra `/api/public-config`. |
| La cámara no abre | Entra por `https://` y revisa el permiso en el candado del navegador. |
| El despliegue no empieza tras un push | Revisa GitHub → **Actions**: las pruebas de `main` deben estar en verde. |
