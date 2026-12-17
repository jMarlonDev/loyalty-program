import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CardsPanel } from '../../src/features/cards-admin';
import { TransferPage } from '../../src/features/transfer';
import { ApiError } from '../../src/lib/api';

const state = vi.hoisted(() => ({
  claim: vi.fn(),
  transfer: vi.fn(),
  rewards: [] as Array<Record<string, unknown>>,
  status: 'active' as 'active' | 'closed',
}));
function setDesktop(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}
vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value }: { value: string }) => (
    <span data-testid="qr-value">{value}</span>
  ),
}));
vi.mock('../../src/lib/auth', () => ({
  useAuth: () => ({ user: null, loading: false, error: null }),
}));
vi.mock('../../src/lib/api', () => ({
  ApiError: class extends Error {
    constructor(
      public status: number,
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
  useCustomerAction: () => ({ mutateAsync: state.claim }),
  useCustomerSession: () => ({
    data: null,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useAction: () => ({
    mutateAsync: state.transfer,
    isPending: false,
    error: null,
  }),
  useResource: (path: string | null) => ({
    data: !path
      ? undefined
      : path.startsWith('/public/programs/')
        ? {
            id: 'p1',
            restaurant_id: 'r1',
            name: 'Club',
            public_code: 'pub-1',
            stamps_required: 5,
            reward_description: 'Premio',
            status: 'active',
            background_color: '#22346B',
            text_color: '#FFFFFF',
          }
        : path.endsWith('/cards')
          ? [
              {
                card_id: 'c1',
                program_name: 'Club',
                status: state.status,
                joined_at: '2026-01-01T00:00:00Z',
                closed_at: null,
                is_reenrollment: true,
                previous_cards_count: 2,
                phone_masked: '••• 45 67',
                stamps: 3,
                pending_rewards: 0,
              },
            ]
          : {
              card_id: 'c1',
              program_name: 'Club',
              status: state.status,
              phone: '+573001234567',
              phone_masked: '••• 45 67',
              joined_at: '2026-01-01T00:00:00Z',
              closed_at:
                state.status === 'closed' ? '2026-01-05T00:00:00Z' : null,
              purge_at:
                state.status === 'closed' ? '2026-01-15T00:00:00Z' : null,
              close_reason: state.status === 'closed' ? 'customer_exit' : null,
              is_reenrollment: true,
              previous_cards_count: 2,
              purchases: [],
              rewards: state.rewards,
              previous_cards: [],
            },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.rewards = [];
  state.status = 'active';
  // @ts-expect-error jsdom no trae matchMedia: sin él el diseño es móvil
  delete window.matchMedia;
});
describe('renovación de dispositivo', () => {
  it('lee el token del fragmento, lo borra de la URL y reclama', async () => {
    window.history.replaceState({}, '', '/transfer#token=abc');
    state.claim.mockResolvedValue({
      card: {
        id: 'c1',
        program_name: 'Club',
        balance: 2,
        target: 8,
        cycle: null,
      },
    });
    render(<TransferPage />);
    await waitFor(() =>
      expect(state.claim).toHaveBeenCalledWith({
        path: '/customer/transfers/claim',
        body: { token: 'abc' },
      }),
    );
    expect(window.location.hash).toBe('');
    expect(
      await screen.findByRole('link', { name: 'Ver mi tarjeta' }),
    ).toBeVisible();
  });
  it('un código inválido muestra el error claro', async () => {
    window.history.replaceState({}, '', '/transfer#token=bad');
    state.claim.mockRejectedValue(new ApiError(409, 'TRANSFER_INVALID', 'x'));
    render(<TransferPage />);
    expect(
      await screen.findByText('El código de renovación no es válido o venció.'),
    ).toBeVisible();
  });
  it('avisa cuando la tarjeta quedó con el número nuevo', async () => {
    window.history.replaceState({}, '', '/transfer#token=phone-tok');
    state.claim.mockResolvedValue({
      phone_changed: true,
      card: {
        id: 'c9',
        program_name: 'Club',
        balance: 2,
        target: 5,
        cycle: { stamps: 2, target: 5 },
      },
    });
    render(<TransferPage />);
    expect(await screen.findByText(/quedó con tu número nuevo/)).toBeVisible();
  });
  it('al recuperar una tarjeta cerrada avisa que empieza desde cero', async () => {
    window.history.replaceState({}, '', '/transfer#token=recover-tok');
    state.claim.mockResolvedValue({
      recovered: true,
      phone_changed: false,
      card: {
        id: 'c10',
        program_name: 'Club',
        balance: 0,
        target: 5,
        cycle: { stamps: 0, target: 5 },
      },
    });
    render(<TransferPage />);
    expect(
      await screen.findByRole('heading', {
        name: 'Tu tarjeta nueva está lista',
      }),
    ).toBeVisible();
    expect(screen.getByText(/Empiezas desde cero/)).toBeVisible();
  });
});
describe('administración de tarjetas', () => {
  it('lista con badge de reinscripción y genera el QR en Renovar tarjeta', async () => {
    state.transfer.mockResolvedValue({
      token: 't',
      url: 'https://x.test/transfer#token=t',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    });
    render(<CardsPanel restaurantId="r1" />);
    expect(screen.getByText('Reinscrita')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Ver detalle/ }));
    expect(await screen.findByText('+573001234567')).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Renovar tarjeta' }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Generar QR de renovación' }),
    );
    expect(await screen.findByTestId('qr-value')).toHaveTextContent(
      'https://x.test/transfer#token=t',
    );
    expect(state.transfer).toHaveBeenCalledWith(
      expect.objectContaining({ body: {} }),
    );
    expect(screen.getByText(/Vence en/)).toBeVisible();
  });
  it('con número nuevo lo envía y avisa que la tarjeta pasará a ese número', async () => {
    state.transfer.mockResolvedValue({
      token: 't2',
      url: 'https://x.test/transfer#token=t2',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      phone_changed: true,
    });
    render(<CardsPanel restaurantId="r1" />);
    fireEvent.click(screen.getByRole('button', { name: /Ver detalle/ }));
    fireEvent.click(await screen.findByLabelText(/cambió de número/));
    fireEvent.change(screen.getByLabelText('Número nuevo'), {
      target: { value: '311 222 3344' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Generar QR de renovación' }),
    );
    expect(await screen.findByText(/pasa al número nuevo/)).toBeVisible();
    expect(state.transfer).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { phone: '311 222 3344', country: 'CO' },
      }),
    );
  });
  it('una tarjeta cerrada muestra hasta cuándo se puede recuperar y genera el QR de recuperación', async () => {
    state.status = 'closed';
    state.transfer.mockResolvedValue({
      token: 't3',
      url: 'https://x.test/transfer#token=t3',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
      phone_changed: false,
      recovery: true,
    });
    render(<CardsPanel restaurantId="r1" />);
    fireEvent.click(screen.getByRole('button', { name: /Ver detalle/ }));
    expect(
      await screen.findByText(/Puedes recuperar su tarjeta/),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Recuperar tarjeta' }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Generar QR de recuperación' }),
    );
    expect(await screen.findByTestId('qr-value')).toHaveTextContent(
      'https://x.test/transfer#token=t3',
    );
  });
  it('en móvil muestra la lista y no la tabla', () => {
    render(<CardsPanel restaurantId="r1" />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Reinscrita')).toBeVisible();
  });
  it('en PC muestra una tabla con encabezados y acción accesible', () => {
    setDesktop(true);
    render(<CardsPanel restaurantId="r1" />);
    expect(screen.getByRole('table')).toBeVisible();
    for (const name of [
      'Teléfono',
      'Programa',
      'Sellos',
      'Premios',
      'Inicio',
      'Estado',
    ])
      expect(screen.getByRole('columnheader', { name })).toBeVisible();
    expect(screen.getByText('Reinscrita')).toBeVisible();
    expect(
      screen.getByRole('button', { name: /Ver detalle.*45 67/ }),
    ).toBeVisible();
  });
  it('filtra activas y cerradas con sus contadores', () => {
    state.status = 'closed';
    render(<CardsPanel restaurantId="r1" />);
    expect(screen.getByRole('button', { name: /Cerradas 1/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Activas 0/ }));
    expect(screen.getByText('No hay tarjetas en este filtro.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Cerradas 1/ }));
    expect(screen.getByRole('button', { name: /Ver detalle/ })).toBeVisible();
  });
  it('el detalle muestra premios en español con fechas', async () => {
    state.rewards = [
      {
        id: 'a',
        description: 'Café gratis',
        status: 'redeemed',
        earned_at: '2026-02-01T10:00:00Z',
        redeemed_at: '2026-02-05T10:00:00Z',
      },
      {
        id: 'b',
        description: 'Postre',
        status: 'available',
        earned_at: '2026-03-01T10:00:00Z',
        redeemed_at: null,
      },
    ];
    render(<CardsPanel restaurantId="r1" />);
    fireEvent.click(screen.getByRole('button', { name: /Ver detalle/ }));
    expect(await screen.findByText(/Café gratis/)).toBeVisible();
    expect(screen.getByText('Entregado')).toBeVisible();
    expect(screen.getAllByText(/Ganado/)).toHaveLength(2);
    expect(screen.getAllByText(/Entregado \d/)).toHaveLength(1);
    expect(screen.getByText('Disponible')).toBeVisible();
    expect(screen.queryByText(/available|redeemed/)).toBeNull();
  });
});
