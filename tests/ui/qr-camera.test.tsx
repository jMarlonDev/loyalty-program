import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QrCamera } from '../../src/components/qr-camera';

const camera = vi.hoisted(() => ({
  decode: vi.fn(),
  stop: vi.fn(),
  trackStop: vi.fn(),
  get: vi.fn(),
  options: undefined as unknown,
}));
vi.mock('@zxing/browser', () => ({
  BrowserQRCodeReader: class {
    constructor(_hints?: unknown, options?: unknown) {
      camera.options = options;
    }
    decodeFromStream = camera.decode;
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  camera.get.mockResolvedValue({
    getTracks: () => [{ stop: camera.trackStop }],
  });
  camera.decode.mockResolvedValue({ stop: camera.stop });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: camera.get },
  });
});
describe('cámara QR móvil', () => {
  it('usa cámara posterior y libera cámara y lector al desmontar', async () => {
    const view = render(<QrCamera onRead={vi.fn()} onClose={vi.fn()} />);
    await screen.findByText('Buscando un código QR…');
    expect(screen.getByText('Escanea el QR del cliente')).toBeVisible();
    expect(camera.get).toHaveBeenCalledWith({
      audio: false,
      video: expect.objectContaining({
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      }),
    });
    // Safari usa zxing: intenta cada 100 ms y no cada 500 ms.
    expect(camera.options).toEqual({ delayBetweenScanAttempts: 100 });
    view.unmount();
    expect(camera.stop).toHaveBeenCalled();
    expect(camera.trackStop).toHaveBeenCalled();
  });
  it('lee una sola vez y detiene la cámara antes de entregar el código', async () => {
    const read = vi.fn();
    render(<QrCamera onRead={read} onClose={vi.fn()} />);
    await screen.findByText('Buscando un código QR…');
    const callback = camera.decode.mock.calls[0]?.[2];
    act(() => {
      callback({ getText: () => 'qr-result' }, undefined, {
        stop: camera.stop,
      });
      callback({ getText: () => 'qr-result' }, undefined, {
        stop: camera.stop,
      });
    });
    expect(read).toHaveBeenCalledExactlyOnceWith('qr-result');
    expect(camera.trackStop).toHaveBeenCalled();
  });
  it('explica denegación y mantiene salida hacia código manual', async () => {
    camera.get.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    render(<QrCamera onRead={vi.fn()} onClose={vi.fn()} />);
    expect(await screen.findByText(/Permiso de cámara denegado/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Cerrar cámara' })).toBeVisible();
  });
  it('cierra recursos si permiso se concede después de desmontar', async () => {
    let grant!: (stream: unknown) => void;
    camera.get.mockReturnValue(
      new Promise((resolve) => {
        grant = resolve;
      }),
    );
    const view = render(<QrCamera onRead={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(camera.get).toHaveBeenCalled());
    view.unmount();
    await act(async () =>
      grant({ getTracks: () => [{ stop: camera.trackStop }] }),
    );
    expect(camera.trackStop).toHaveBeenCalled();
    expect(camera.decode).not.toHaveBeenCalled();
  });
  it('ofrece la linterna si la cámara la permite y pide enfoque continuo', async () => {
    const apply = vi.fn().mockResolvedValue(undefined);
    const track = {
      stop: camera.trackStop,
      getCapabilities: () => ({ torch: true, focusMode: ['continuous'] }),
      applyConstraints: apply,
    };
    camera.get.mockResolvedValue({
      getTracks: () => [track],
      getVideoTracks: () => [track],
    });
    render(<QrCamera onRead={vi.fn()} onClose={vi.fn()} />);
    const torch = await screen.findByRole('button', { name: 'Linterna' });
    expect(apply).toHaveBeenCalledWith({
      advanced: [{ focusMode: 'continuous' }],
    });
    fireEvent.click(torch);
    expect(
      await screen.findByRole('button', { name: 'Apagar luz' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(apply).toHaveBeenCalledWith({ advanced: [{ torch: true }] });
  });
  it('sin linterna no muestra el botón', async () => {
    render(<QrCamera onRead={vi.fn()} onClose={vi.fn()} />);
    await screen.findByText('Buscando un código QR…');
    expect(screen.queryByRole('button', { name: 'Linterna' })).toBeNull();
  });
});
