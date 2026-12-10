# NEXT-007 — Registro de premios y pantallas para PC

Aprobada por el usuario el 2026-12-10. Amplía [NEXT-003](NEXT-003-cycles-redemption.md) y [NEXT-006](NEXT-006-inscripcion-cliente.md).

## Por qué
El cliente no entendía que, al ganar, su tarjeta vuelve a 0 y el premio queda guardado con un QR propio de un solo uso. Tampoco veía los premios ya entregados. En PC los elementos quedaban dispersos.

## Alcance
- **Móvil (≤ 900 px): conserva su diseño actual.** Solo recibe el historial de premios, los textos corregidos y los arreglos de fallos.
- **PC (≥ 901 px): diseño nuevo.** Breakpoint único: `(min-width: 901px)`.
- Sin migraciones, dependencias, colores nuevos ni cambios en las reglas de sellos.

## Reglas
| ID | Regla |
|---|---|
| P-01 | `RewardSummary` incluye `redeemed_at` (fecha ISO o `null`). La tarjeta devuelve todos los premios `available` y, en total, hasta 200, del más reciente al más antiguo. |
| P-02 | Solo un premio `available` tiene QR. Al entregarse, el QR desaparece y el premio pasa al historial con sus fechas de obtención y entrega. |
| P-03 | Escanear un premio ya entregado da `409 VOUCHER_CONSUMED` «Este premio ya fue usado.»; uno caducado, `409 VOUCHER_EXPIRED` «El comprobante ha caducado. Solicita uno nuevo.». Uno revocado, ajeno o inexistente sigue dando 404. |
| P-04 | `/cards` abre directamente la tarjeta de la sesión (`card_id`). Las sesiones heredadas sin `card_id` conservan la lista. |
| P-05 | El cliente no puede cerrar sesión. «Salir del programa» sigue al final y con doble confirmación. |
| P-06 | Con varias sucursales, el empleado puede elegir la sucursal al entregar un premio. |
| P-07 | La entrega solo se ofrece al escanear el QR del premio. Al terminar no se ofrece sellar con ese mismo código. |

## Pantallas en PC
- **Cliente:** bloque centrado; a la izquierda tarjeta, progreso y QR; a la derecha «Premios disponibles» con «Ver QR» (ventana centrada con un solo código) e «Historial».
- **Empleado:** a la izquierda escanear, cámara y código manual; a la derecha el resultado, o una guía si aún no hay ninguno.
- **Admin:** menú lateral, contenido centrado con ancho máximo; clientes en tabla (teléfono, programa, sellos, premios, inicio, estado) y detalle con premios y fechas.

## Enfoques
Elegido: un solo árbol de componentes con `useDesktop()` donde cambia la interacción y CSS en `@media (min-width: 901px)` para el resto. Descartados: páginas separadas por dispositivo (duplican lógica) y una única página larga (repite el problema).
