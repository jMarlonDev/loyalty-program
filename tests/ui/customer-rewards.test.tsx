import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerCardsPage } from '../../src/features/customer';
import type { CardView, RewardView } from '../../src/lib/types';
import { formatDate } from '../../src/lib/utils';

const state = vi.hoisted(() => ({
  session: null as { phone_masked: string; card_id?: string | null } | null,
  card: null as unknown as CardView,
}));
const restaurantId = '11111111-1111-4111-8111-111111111111';
const cardId = '22222222-2222-4222-8222-222222222222';
const rewardId = '66666666-6666-4666-8666-666666666666';
vi.mock('../../src/lib/public-config', () => ({
  useAppOrigin: () => ({
    origin: 'https://loyalty.example',
    isPublic: true,
    error: null,
  }),
}));
vi.mock('../../src/lib/realtime', () => ({ useCardEvents: vi.fn() }));
vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value, title }: { value: string; title?: string }) => (
    <span role="img" aria-label={title} data-testid="qr-value">
      {value}
    </span>
  ),
}));
vi.mock('../../src/lib/api', () => ({
  ApiError: class extends Error {},
  useCustomerAction: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    error: null,
  }),
  useCustomerSession: () => ({
    data: state.session,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useCustomerResource: (path: string | null) => ({
    data:
      path === '/customer/cards'
        ? [state.card]
        : path?.endsWith('/qr')
          ? { token: 'a'.repeat(43) }
          : path?.startsWith('/customer/cards/')
            ? state.card
            : undefined,
    isLoading: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

function reward(overrides: Partial<RewardView> = {}): RewardView {
  return {
    id: rewardId,
    description: 'Un café',
    status: 'available',
    accounting_mode: 'debit_on_redemption',
    earned_at: '2026-10-19T12:00:00.000Z',
    redeemed_at: null,
    voucher: { token: 'b'.repeat(43), expires_at: null },
    whatsapp_url: 'https://wa.me/573001234567',
    ...overrides,
  };
}
function card(rewards: RewardView[] = []): CardView {
  return {
    id: cardId,
    membership_id: '33333333-3333-4333-8333-333333333333',
    program_id: '44444444-4444-4444-8444-444444444444',
    restaurant_id: restaurantId,
    restaurant_name: 'Café Central',
    program_name: 'Club Visitas',
    status: 'active',
    version: 1,
    balance: 0,
    target: 8,
    cycle: {
      id: '55555555-5555-4555-8555-555555555555',
      number: 2,
      state: 'collecting',
      stamps: 0,
      target: 8,
    },
    rewards,
    program: {
      name: 'Club Visitas',
      description: null,
      stamps_required: 8,
      reward_description: 'Un café',
      logo_url: null,
      background_color: '#22346B',
      text_color: '#FFFFFF',
      card_message: null,
      public_code: 'club',
    },
  };
}
function desktop(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}
beforeEach(() => {
  state.session = { phone_masked: '••• 45 67', card_id: cardId };
  state.card = card();
  window.history.replaceState({}, '', '/cards');
  window.localStorage.clear();
  window.sessionStorage.clear();
  desktop(false);
});
afterEach(() => {
  // biome-ignore lint/suspicious/noExplicitAny: restaura jsdom sin matchMedia
  delete (window as any).matchMedia;
});

describe('cliente: apertura directa', () => {
  it('abre la tarjeta de la sesión sin lista ni botón «Mis tarjetas»', async () => {
    render(<CustomerCardsPage />);
    expect(
      await screen.findByRole('heading', { name: 'Club Visitas', level: 1 }),
    ).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: 'Mis tarjetas' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Mis tarjetas/ }),
    ).not.toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('una sesión heredada sin card_id conserva la lista y el botón atrás', async () => {
    state.session = { phone_masked: '••• 45 67', card_id: null };
    render(<CustomerCardsPage />);
    expect(screen.getByRole('heading', { name: 'Mis tarjetas' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Club Visitas/ }));
    expect(
      await screen.findByRole('button', { name: /Mis tarjetas/ }),
    ).toBeVisible();
    expect(window.location.search).toBe(`?card=${cardId}`);
  });
});

describe('cliente: premios e historial', () => {
  it('con un premio explica que se guarda, que la tarjeta sigue y que sirve una vez', () => {
    state.card = card([reward()]);
    render(<CustomerCardsPage />);
    expect(
      screen.getByText(
        '¡Ganaste un premio! Está guardado y tu tarjeta empezó de nuevo: puedes seguir sumando sellos.',
      ),
    ).toBeVisible();
    expect(screen.getByText(/Muestra tu QR en cada compra/)).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Premios disponibles (1)' }),
    ).toBeVisible();
    expect(screen.getByText(/Sirve una sola vez/)).toBeVisible();
    expect(screen.getByText(/Obtenido el/)).toBeVisible();
  });

  it('con varios premios cambia el aviso y lista uno por premio', () => {
    state.card = card([
      reward(),
      reward({
        id: '77777777-7777-4777-8777-777777777777',
        description: 'Postre',
      }),
    ]);
    render(<CustomerCardsPage />);
    expect(
      screen.getByText(
        'Tienes 2 premios guardados. Reclámalos cuando quieras; tu tarjeta sigue sumando sellos.',
      ),
    ).toBeVisible();
    expect(screen.getAllByLabelText('QR de tu premio')).toHaveLength(2);
  });

  it('muestra el historial con fechas y sin QR ni token de premios usados', () => {
    state.card = card([
      reward({
        id: '88888888-8888-4888-8888-888888888888',
        description: 'Postre entregado',
        status: 'redeemed',
        redeemed_at: '2026-11-02T15:00:00.000Z',
        voucher: null,
        whatsapp_url: null,
      }),
      reward({
        id: '99999999-9999-4999-8999-999999999999',
        description: 'Café anulado',
        status: 'cancelled',
        voucher: null,
        whatsapp_url: null,
      }),
    ]);
    render(<CustomerCardsPage />);
    const history = screen
      .getByRole('heading', { name: 'Historial' })
      .closest('section') as HTMLElement;
    expect(within(history).getByText('Postre entregado')).toBeVisible();
    expect(within(history).getByText('Entregado')).toBeVisible();
    expect(within(history).getByText('Cancelado')).toBeVisible();
    expect(
      within(history).getByText((text) =>
        text.includes(`Entregado el ${formatDate('2026-11-02T15:00:00.000Z')}`),
      ),
    ).toBeVisible();
    expect(
      within(history).getAllByText((text) =>
        text.includes(`Obtenido el ${formatDate('2026-10-19T12:00:00.000Z')}`),
      )[0],
    ).toBeVisible();
    expect(history.querySelector('[data-testid="qr-value"]')).toBeNull();
    expect(screen.queryByLabelText('QR de tu premio')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('b'.repeat(43));
  });

  it('sin historial dice qué aparecerá', () => {
    render(<CustomerCardsPage />);
    expect(
      screen.getByText('Aquí verás los premios que ya recibiste.'),
    ).toBeVisible();
  });

  it('una caché sin redeemed_at no falla y omite la fecha de entrega', () => {
    const old = reward({
      status: 'redeemed',
      voucher: null,
      whatsapp_url: null,
    });
    // biome-ignore lint/suspicious/noExplicitAny: simula caché anterior a NEXT-007
    delete (old as any).redeemed_at;
    state.card = card([old]);
    render(<CustomerCardsPage />);
    expect(screen.getByText('Entregado')).toBeVisible();
    expect(screen.queryByText(/Entregado el/)).not.toBeInTheDocument();
  });

  it('mantiene «Salir del programa» al final y sin cerrar sesión', () => {
    render(<CustomerCardsPage />);
    expect(
      screen.getByRole('button', { name: 'Salir del programa' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /cerrar sesión/i }),
    ).not.toBeInTheDocument();
  });
});

describe('cliente en PC', () => {
  it('cada premio es una fila con «Ver QR» y el código solo se ve en la ventana', async () => {
    desktop(true);
    state.card = card([reward()]);
    render(<CustomerCardsPage />);
    expect(screen.queryByLabelText('QR de tu premio')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver QR' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('QR de tu premio')).toBeVisible();
    expect(
      within(dialog).getByRole('button', { name: 'Generar un código nuevo' }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole('link', { name: 'Enviar a mi WhatsApp' }),
    ).toBeVisible();
  });

  it('si el premio abierto se entrega, cierra la ventana y avisa', async () => {
    desktop(true);
    state.card = card([reward()]);
    const view = render(<CustomerCardsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver QR' }));
    await screen.findByRole('dialog');
    state.card = card([
      reward({
        status: 'redeemed',
        redeemed_at: '2026-12-10T10:00:00.000Z',
        voucher: null,
        whatsapp_url: null,
      }),
    ]);
    await act(async () => {
      view.rerender(<CustomerCardsPage />);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.getByText('Premio entregado. Lo guardamos en tu historial.'),
    ).toBeVisible();
    expect(
      screen.getByText((text) =>
        text.includes(`Entregado el ${formatDate('2026-12-10T10:00:00.000Z')}`),
      ),
    ).toBeVisible();
  });
});
