# Pruebas manuales

Guía para probar con un **celular como cliente**, otro como **empleado** y una **PC como admin**. La base empieza vacía: no hay cuentas predefinidas.

## Arranque

```sh
docker start loyalty-db
npm run migrate
npm run local      # http://192.168.33.9:3000 (o la IP de APP_ORIGIN)
```

Usa `npm run local` y no `npm run dev` para probar en el celular: carga unas 30 veces más rápido.

## Flujo principal

| # | Quién | Acción | Resultado esperado |
| --- | --- | --- | --- |
| A | Admin (PC) | Portada → «Crear mi programa» → nombre, correo y contraseña (8+ caracteres, letras y números) → nombre del restaurante | Entra al panel. Se crea sola la «Sucursal principal». |
| B | Admin | «Crear tarjeta» → nombre, sellos y recompensa | Aparece el QR del local con enlace para copiar, descargar o imprimir. |
| C | Admin | «Empleados» → «Generar invitación» | QR y enlace de un solo uso, válidos 24 h. |
| D | Empleado (otro celular o navegador) | Escanea el QR o abre el enlace → crea su cuenta | Entra directo al escáner y no ve la gestión del negocio. |
| E | Cliente (celular) | Escanea el QR del local → escribe su teléfono | Ve su tarjeta con 0 sellos y su QR personal. |
| F | Empleado | Escanea el QR del cliente | «¡Sello agregado!» sin confirmar nada. La tarjeta del cliente se actualiza sola. |
| G | Empleado | Escanea otra vez al mismo cliente enseguida | ❌ Avisa cuánto falta para el siguiente sello (`STAMP_COOLDOWN_MINUTES`; 4 h en producción). |

**Cámara:** el botón «Escanear QR del cliente» exige HTTPS. Por HTTP en la red local, el empleado puede usar la cámara normal del celular (el QR abre la app y suma el sello) o escribir el código.

## Teléfonos de prueba (Colombia, país CO)

Son ficticios, no reciben mensajes:

| Alias | Escribir | Se guarda como |
| --- | --- | --- |
| Ana | `300 123 4567` | `+573001234567` |
| Ana (otro formato) | `+573001234567` | `+573001234567` |
| Beto | `310 555 0001` | `+573105550001` |
| Carla | `320 555 0002` | `+573205550002` |

Para simular «otro dispositivo» puedes usar otro navegador o una ventana privada: cada uno tiene su propia cookie.

## D-01 — Inscripción del cliente

| # | Dispositivo | Acción / dato | Resultado esperado |
| --- | --- | --- | --- |
| 1 | Celular A | Abrir `/join/<código>` | Se ven el restaurante, los sellos necesarios, la recompensa y el formulario de teléfono. |
| 2 | Celular A | Cerrar sin escribir nada | No se crea nada y el admin no ve ninguna tarjeta nueva. |
| 3 | Celular A | Escribir `300 123 4567` | Tarjeta de Ana con **0 sellos**, visible de inmediato. |
| 4 | Celular A | Cerrar el navegador y volver a abrir el enlace o la tarjeta | Se ve la misma tarjeta sin escribir nada y no hay botón «Cerrar sesión». |
| 5 | Celular A | Volver a escanear el QR del local | Se muestra su tarjeta y no aparece el formulario para crear otra. |
| 6 | Navegador B (ventana privada) | Escribir `+573001234567` (Ana con otro formato) | ❌ «Este número ya tiene una tarjeta activa». No se ven sellos ni datos de Ana. |
| 7 | Navegador B | Escribir `300 123 4567` | ❌ El mismo rechazo: los dos formatos son el mismo número. |
| 8 | Navegador C | Intentar el alta 6 veces en menos de una hora con números al azar | Del intento 6 en adelante: ❌ «Demasiados intentos. Intenta más tarde.» |
| 9 | PC (empleado) | Sumar 2 sellos a Ana | El celular A muestra 2 sellos. |
| 10 | Celular A | Perfil → «Salir del programa» | Primera confirmación «Vas a perder tus N sellos» y, si tiene premios, el aviso «Tienes N premio(s) sin reclamar y lo vas a perder». La segunda avisa que el local puede darle una tarjeta nueva durante 10 días. |
| 11 | Celular A | Segunda confirmación | «Saliste del programa». Al recargar ya no se ve la tarjeta y al escanear el QR aparece de nuevo el formulario. |
| 12 | PC (admin o empleado) | «Tarjetas» | La tarjeta de Ana aparece **Cerrada**, con «Se borra el …» (10 días después del cierre). En el detalle: «Recuperar tarjeta». |
| 12b | PC → Celular A | «Recuperar tarjeta» → «Generar QR de recuperación» → escanearlo con el celular de Ana | «Tu tarjeta nueva está lista. Empiezas desde cero». En «Tarjetas» la nueva está **Activa** con «Reinscrito» y la cerrada sigue listada hasta su fecha de borrado. Repetirlo da ❌ «ya tiene una tarjeta activa». |
| 13 | Celular B (Beto, tras salir) | Escanear el QR del local y escribir su mismo número | Se crea una tarjeta nueva desde cero y su tarjeta cerrada desaparece de «Tarjetas» en ese momento. |
| 14 | PC (admin) | «Tarjetas» | La nueva tarjeta de Beto está **Activa**, sin historial anterior. |
| 15 | Dos navegadores a la vez | Alta simultánea con `310 555 0001` (Beto) | Uno recibe la tarjeta y el otro ❌ «Este número ya tiene una tarjeta activa». En el admin hay una sola tarjeta activa de Beto. |

### Renovar tarjeta (celular nuevo o número nuevo)

| # | Dispositivo | Acción / dato | Resultado esperado |
| --- | --- | --- | --- |
| 16 | Celular A | Darle sellos a Beto (o usar Ana) y anotar el saldo | — |
| 17 | Celular B (nuevo) | Escribir el mismo número | ❌ «Este número ya tiene una tarjeta activa» y una ayuda para pedir en el local que renueven su tarjeta. |
| 18 | PC (admin o empleado) | «Tarjetas» → detalle → «Renovar tarjeta» → «Generar QR de renovación» | Aparece un QR con una cuenta atrás de 10 min. |
| 19 | Celular B | Escanear ese QR | «Tu tarjeta está renovada» con **los mismos sellos**. |
| 20 | Celular A (viejo) | Recargar | ❌ Ya no tiene acceso: pide unirse de nuevo y no muestra la tarjeta. |
| 21 | Otro dispositivo | Escanear el mismo QR otra vez | ❌ «El código de renovación no es válido o venció.» |
| 22 | PC (admin) | Generar un QR y esperar más de 10 min antes de escanearlo | ❌ El mismo mensaje de vencido. |
| 23 | PC (empleado) | «Renovar tarjeta» → marcar «El cliente cambió de número» → escribir un número que ya tiene tarjeta activa | ❌ «Ese número ya tiene una tarjeta activa en el programa.» |
| 24 | PC (empleado) | Lo mismo con un número libre (`311 222 3344`) y escanear el QR con el celular del cliente | «…y quedó con tu número nuevo». En «Tarjetas» la tarjeta aparece con el número nuevo y los mismos sellos; el número anterior queda libre para inscribirse desde cero. |

Todos los pasos dejan rastro en la auditoría: `CARD_CREATED`, `ENROLL_REJECTED_ACTIVE`, `CARD_CLOSED` (con `purge_at`), `CARD_TRANSFER_ISSUED` (con `recovery`), `CARD_TRANSFERRED` (con `phone_changed`) y `CARD_RECOVERED`.
