import { useSyncExternalStore } from 'react';

/** Mismo corte que `@media (min-width: 901px)` en `src/styles`. */
const query = '(min-width: 901px)';

function media() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
    ? window.matchMedia(query)
    : null;
}

function subscribe(onChange: () => void) {
  const list = media();
  list?.addEventListener('change', onChange);
  return () => list?.removeEventListener('change', onChange);
}

/** Pantalla de PC. En el servidor y sin `matchMedia` responde móvil. */
export function useDesktop(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  );
}
