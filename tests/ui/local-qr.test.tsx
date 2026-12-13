import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalQrPage } from '../../src/features/local-qr';
import type { Program } from '../../src/lib/types';

afterEach(() => vi.unstubAllGlobals());
const program: Program = {
  id: 'p1',
  name: 'Club Burger',
  description: null,
  stamps_required: 6,
  reward_description: 'Hamburguesa gratis',
  logo_url: null,
  background_color: '#22346B',
  text_color: '#FFFFFF',
  card_message: null,
  status: 'active',
  public_code: 'club-code',
  restaurant_name: 'Estacion Burger',
};
describe('QR del local', () => {
  it('muestra el QR de inscripción con el origen público y la recompensa', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes('public-config')
          ? Response.json({
              data: { appOrigin: 'https://lealtad.example.com' },
            })
          : Response.json({ data: program }),
      ),
    );
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <LocalQrPage code="club-code" initialProgram={program} />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole('link', {
        name: 'https://lealtad.example.com/join/club-code',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: 'QR para que tus clientes se inscriban',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Club Burger' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Hamburguesa gratis')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Volver al panel/ }),
    ).toHaveAttribute('href', '/app');
  });
});
