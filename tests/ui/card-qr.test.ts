import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cardScanUrl,
  clearPendingScan,
  inferScanPurpose,
  parseCardScan,
  readPendingScan,
  savePendingScan,
} from '../../src/lib/card-qr';

const scan = {
  token: 'a'.repeat(43),
  restaurantId: '11111111-1111-4111-8111-111111111111',
  purpose: 'card' as const,
};
const origin = 'https://loyalty.example';
beforeEach(() => {
  sessionStorage.clear();
  vi.useRealTimers();
});
describe('QR de tarjeta c1 y origen distinto', () => {
  const c1 = `c1${'A'.repeat(48)}`;
  it('acepta el token c1 de 50 chars aunque el host del QR difiera', () => {
    const url = cardScanUrl('https://tunel.trycloudflare.com', {
      token: c1,
      restaurantId: scan.restaurantId,
    });
    expect(parseCardScan(url, 'http://192.168.33.9:3000')).toEqual({
      token: c1,
      restaurantId: scan.restaurantId,
      purpose: 'card',
    });
    expect(parseCardScan(c1, origin, scan.restaurantId)?.token).toBe(c1);
  });
  it('rechaza rutas ajenas, tokens mal formados y protocolos raros', () => {
    const frag = `#token=${c1}&restaurant=${scan.restaurantId}`;
    expect(parseCardScan(`https://x.example/otra${frag}`, origin)).toBeNull();
    expect(parseCardScan(`javascript:alert(1)${frag}`, origin)).toBeNull();
    expect(
      parseCardScan(
        `https://x.example/scan#token=c1corto&restaurant=${scan.restaurantId}`,
        origin,
      ),
    ).toBeNull();
  });
  it('infiere el tipo desde token o enlace', () => {
    expect(inferScanPurpose(c1, origin)).toBe('card');
    expect(
      inferScanPurpose(
        cardScanUrl(origin, { ...scan, purpose: 'reward' }),
        origin,
      ),
    ).toBe('reward');
    expect(inferScanPurpose('nada', origin)).toBeNull();
  });
});
describe('QR privado móvil', () => {
  it('el token queda solo en fragmento, fuera de URL enviada al servidor', () => {
    const url = new URL(cardScanUrl(origin, scan));
    expect(url.pathname).toBe('/scan');
    expect(url.search).toBe('');
    expect(url.origin + url.pathname + url.search).not.toContain(scan.token);
    expect(parseCardScan(url.href, origin)).toEqual(scan);
  });
  it('acepta token anterior y rechaza origen ajeno, usuario embebido y duplicados', () => {
    expect(parseCardScan(scan.token, origin, scan.restaurantId)).toEqual(scan);
    expect(
      parseCardScan('https://evil.example/otra#token=' + scan.token, origin),
    ).toBeNull();
    expect(
      parseCardScan(
        cardScanUrl(origin, scan).replace('https://', 'https://bad@'),
        origin,
      ),
    ).toBeNull();
    expect(
      parseCardScan(`${cardScanUrl(origin, scan)}&token=${scan.token}`, origin),
    ).toBeNull();
  });
  it('genera un QR de canje distinto para el premio', () => {
    const reward = { ...scan, purpose: 'reward' as const };
    const url = new URL(cardScanUrl(origin, reward));
    expect(url.pathname).toBe('/reward');
    expect(url.search).toBe('');
    expect(parseCardScan(url.href, origin)).toEqual(reward);
    expect(parseCardScan(cardScanUrl(origin, scan), origin)).toEqual(scan);
  });
  it('conserva un solo QR temporal por pestaña y lo elimina a los diez minutos', () => {
    vi.useFakeTimers();
    expect(savePendingScan(scan)).toBe(true);
    expect(readPendingScan()).toEqual(scan);
    expect(localStorage.length).toBe(0);
    vi.advanceTimersByTime(600_001);
    expect(readPendingScan()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });
  it('acepta el origen canónico y otros hosts, validando ruta y token', () => {
    expect(
      parseCardScan(
        cardScanUrl(origin, scan),
        'http://localhost:3000',
        scan.restaurantId,
        origin,
      ),
    ).toEqual(scan);
    expect(
      parseCardScan(
        cardScanUrl('https://evil.example', scan),
        'http://localhost:3000',
        scan.restaurantId,
        origin,
      ),
    ).toEqual(scan); // el host ya no se valida; sí la ruta y el token
  });
  it('limpia datos al resolver o cerrar sesión y resiste almacenamiento inaccesible', () => {
    savePendingScan(scan);
    clearPendingScan();
    expect(readPendingScan()).toBeNull();
    const failed = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    expect(savePendingScan(scan)).toBe(false);
    failed.mockRestore();
  });
});
