import textFont from '@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2?url';
import type { QueryClient } from '@tanstack/react-query';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router';
import { ForcePasswordChange } from '@/features/force-password-change';
import { AuthProvider } from '@/lib/auth';
import '../styles.css';
import '../styles/admin.css';
import '../styles/customer.css';
import '../styles/operations.css';
import '../styles/landing.css';
import '../styles/theme.css';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    head: () => ({
      meta: [
        { charSet: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { title: 'Lealtad · Cada visita cuenta' },
        {
          name: 'description',
          content:
            'Tarjetas de fidelización para tu restaurante. Acumula sellos, comparte tu QR y recompensa cada visita.',
        },
        { name: 'theme-color', content: '#f7f5ef' },
      ],
      links: [
        {
          rel: 'preload',
          href: textFont,
          as: 'font',
          type: 'font/woff2',
          crossOrigin: 'anonymous',
        },
      ],
    }),
    component: Root,
    notFoundComponent: () => (
      <main id="main-content" className="standalone stack">
        <h1>No encontramos esta página</h1>
        <p>Comprueba el enlace o vuelve al inicio.</p>
        <a href="/">Volver al inicio</a>
      </main>
    ),
    errorComponent: ({ reset }) => (
      <main id="main-content" className="standalone stack">
        <h1>No pudimos cargar esta página</h1>
        <p>Vuelve a intentarlo en un momento.</p>
        <button type="button" onClick={reset}>
          Reintentar
        </button>
        <a href="/">Volver al inicio</a>
      </main>
    ),
  },
);

function Root() {
  const { queryClient } = Route.useRouteContext();
  return (
    <html lang="es">
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <a className="skip-link" href="#main-content">
              Saltar al contenido
            </a>
            <ForcePasswordChange>
              <Outlet />
            </ForcePasswordChange>
          </AuthProvider>
        </QueryClientProvider>
        <Scripts />
      </body>
    </html>
  );
}
