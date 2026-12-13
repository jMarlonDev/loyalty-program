import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { exampleProgram, LoyaltyCard } from '../../src/components/loyalty-card';
import { Button } from '../../src/components/ui/button';
import { Dialog } from '../../src/components/ui/dialog';
import { LandingPage } from '../../src/features/landing';

describe('tarjeta digital y accesibilidad', () => {
  it('expone el saldo y genera un QR real únicamente con token', () => {
    const view = render(<LoyaltyCard program={exampleProgram} balance={3} />);
    expect(screen.getByLabelText('3 de 8 sellos')).toBeInTheDocument();
    expect(screen.queryByLabelText('QR de tu tarjeta')).not.toBeInTheDocument();
    view.rerender(
      <LoyaltyCard
        program={exampleProgram}
        balance={3}
        token={'a'.repeat(43)}
      />,
    );
    expect(
      screen.getByLabelText('QR de tu tarjeta').querySelector('path'),
    ).not.toBeNull();
  });
  it('respeta metas grandes sin crear millones de elementos', () => {
    const { container } = render(
      <LoyaltyCard
        program={{ ...exampleProgram, stamps_required: 2147483647 }}
        balance={5}
      />,
    );
    expect(container.querySelectorAll('.stamp')).toHaveLength(20);
    expect(screen.getByText('5 de 2147483647 sellos')).toBeVisible();
  });
  it('identifica explícitamente la tarjeta de ejemplo', () => {
    render(<LoyaltyCard program={exampleProgram} example />);
    expect(screen.getByText(/sin valor comercial/)).toBeVisible();
  });
  it('el logo roto muestra un icono y conserva el nombre', () => {
    const { container } = render(
      <LoyaltyCard
        program={{
          ...exampleProgram,
          logo_url: 'https://example.com/logo.png',
        }}
      />,
    );
    const logo = container.querySelector('img');
    if (!logo) throw new Error('Expected logo image');
    fireEvent.error(logo);
    expect(container.querySelector('img')).toBeNull();
    expect(
      screen.getByRole('heading', { name: exampleProgram.name }),
    ).toBeVisible();
  });
  it('el diálogo incluye nombre accesible y cierre por teclado', () => {
    let closed = false;
    render(
      <Dialog
        open
        onOpenChange={(value) => {
          closed = !value;
        }}
        title="Cerrar tarjeta"
        description="Confirma la operación."
      >
        <Button>Aceptar</Button>
      </Dialog>,
    );
    expect(
      screen.getByRole('dialog', { name: 'Cerrar tarjeta' }),
    ).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closed).toBe(true);
  });
  it('ROLE-001 la portada solo ofrece «Iniciar sesión» y el acceso de clientes', () => {
    render(<LandingPage />);
    const header = screen.getByRole('banner');
    const headerLinks = within(header)
      .getAllByRole('link')
      .map((link) => link.textContent?.trim());
    expect(headerLinks).toEqual(['lealtad.', 'Iniciar sesión']);
    for (const link of screen.getAllByRole('link', { name: /Iniciar sesión/ }))
      expect(link).toHaveAttribute('href', '/auth');
    expect(
      screen.queryByRole('link', { name: /Crear mi programa|Administrar/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Apple Wallet|Google Wallet/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Ver mis tarjetas/ }),
    ).toHaveAttribute('href', '/cards');
    // Sin flechas en los botones de la portada.
    expect(document.querySelector('.lucide-arrow-right')).toBeNull();
  });
  it('LANDING la tarjeta de ejemplo se recorre con teclado y celebra el premio', () => {
    render(<LandingPage />);
    expect(
      screen.getByText('Tarjeta de ejemplo · sin valor comercial'),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '3 de 8 sellos' })).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Sello 1 de 8, completado' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sello 5 de 8' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Actívalo para celebrar/ }),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      '¡Premio desbloqueado!',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Simular visita' }));
    expect(screen.getByRole('group', { name: '4 de 8 sellos' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: /Ir al paso/ })).toHaveLength(
      4,
    );
  });
  it('LANDING el primer clic en el premio celebra aunque la página acabe de cargar', () => {
    // performance.now() < 1,5 s justo al abrir la página (como en el CI).
    const now = vi.spyOn(performance, 'now').mockReturnValue(200);
    try {
      render(<LandingPage />);
      fireEvent.click(
        screen.getByRole('button', { name: /Actívalo para celebrar/ }),
      );
      expect(screen.getByRole('status')).toHaveTextContent(
        '¡Premio desbloqueado!',
      );
    } finally {
      now.mockRestore();
    }
  });
});
