# Registro de premios y pantallas para PC — plan

**Goal:** El cliente ve sus premios y su historial, y las tres áreas aprovechan el PC sin cambiar el diseño móvil.
**Architecture:** Cambio aditivo en el contrato de la tarjeta; `useDesktop()` y CSS ≥ 901 px en la UI. Cuatro tareas con archivos disjuntos, en paralelo.
**Tech Stack:** TanStack Start, React 19, Tailwind/CSS propio, Hono/pg, Vitest, Biome.
**Spec:** `backend/docs/specs/NEXT-007-premios-y-pc.md`

## Global Constraints
- El aspecto a ≤ 900 px no cambia, salvo lo que indica la spec. Todo CSS nuevo de diseño va dentro de `@media (min-width: 901px)`.
- Sin dependencias ni migraciones nuevas. Textos en español claro. Objetivos táctiles de 44 px.
- Nadie edita `src/styles.css`, `src/lib/types.ts` ni `src/lib/use-desktop.ts` (tarea 0, ya hecha).
- Sin commits ni push: los hace quien coordina.

## Review Focus
- Premio ganado hace mucho con más de 20 posteriores: sigue visible con su QR (tarea 1).
- QR de premio abierto en PC cuando el empleado lo entrega: la ventana se cierra sola y lo explica (tarea 2).
- Caché local antigua sin `redeemed_at`: la tarjeta se pinta sin fallar (tarea 2).
- Empleado con varias sucursales y sin una recordada: puede entregar (tarea 3).
- Teléfono o programa muy largo en la tabla: no desborda la página (tarea 4).

### Tarea 0 — Base común (coordinador)
- [x] `useDesktop(): boolean` en `src/lib/use-desktop.ts` (false en SSR y sin `matchMedia`).
- [x] `redeemed_at?: string | null` en `RewardView` y en los premios de `AdminCardDetail`.
- [x] `src/styles/{customer,operations,admin}.css`, cargados después de `styles.css`.

### Tarea 1 — Servidor
Archivos: `backend/src/infrastructure/next-repository.ts` (`rewardView`, `view`, `scan`), `backend/src/application/next.ts`, `backend/src/presentation/http/next-openapi.ts`, `backend/tests/**`.
- [x] Pruebas RED: P-01 (fecha tras canjear; un premio disponible más antiguo que otros 20 sigue presente) y P-03 (usado, caducado, revocado).
- [x] Implementar hasta GREEN; unitarias y `npm run test:db`.

### Tarea 2 — Cliente
Archivos: `src/features/customer.tsx`, `src/features/customer-rewards.tsx` (nuevo), `src/components/loyalty-card.tsx`, `src/styles/customer.css`, `tests/ui/customer-*.test.tsx`.
- [x] Pruebas RED: historial con fechas, P-02, P-04, ventana en PC que se cierra al entregarse, caché antigua.
- [x] Implementar hasta GREEN.

### Tarea 3 — Empleado
Archivos: `src/features/operations.tsx`, `src/features/scan.tsx`, `src/components/qr-camera.tsx`, `src/styles/operations.css`, `tests/ui/{operations,scan,qr-camera}.test.tsx`, `tests/browser/fullstack.spec.ts`.
- [x] Pruebas RED: P-06, P-07, «ya fue usado», guía en PC.
- [x] Implementar hasta GREEN. Botón de entrega: «Confirmar entrega».

### Tarea 4 — Admin
Archivos: `src/features/{workspace,cards-admin,programs,branches,staff,results,management}.tsx`, `src/styles/admin.css`, `tests/ui/{workspace,management,transfer-cards,branches-staff}.test.tsx`.
- [x] Pruebas RED: tabla en PC, lista en móvil, premios con estado en español y fechas.
- [x] Implementar hasta GREEN.

### Tarea 5 — Cierre (coordinador)
- [x] `npm run check`, `npm run test:db`, `npm run build`, navegador en PC y móvil, capturas, `CLAUDE.md`.
