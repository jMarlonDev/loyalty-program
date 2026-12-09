import { describe, expect, it } from 'vitest';
import { clientAddress } from '../../src/server/client-address';

function incoming(headers: Record<string, string>, ip = '10.0.0.9') {
  return Object.assign(new Request('http://localhost/api/v1/me', { headers }), {
    context: { clientAddress: ip },
  });
}
const forged = {
  'cf-connecting-ip': '203.0.113.7',
  'x-forwarded-for': '198.51.100.1, 203.0.113.7',
};

describe('dirección del cliente detrás de un proxy', () => {
  it('fuera de Render ignora las cabeceras y usa la conexión', () => {
    expect(clientAddress(incoming(forged), {})).toBe('10.0.0.9');
  });
  it('en Render usa la IP que fija Cloudflare y nunca X-Forwarded-For', () => {
    const env = { RENDER: 'true' };
    expect(clientAddress(incoming(forged), env)).toBe('203.0.113.7');
    expect(
      clientAddress(incoming({ 'x-forwarded-for': '198.51.100.1' }), env),
    ).toBe('10.0.0.9');
  });
  it('descarta un valor que no es una IP', () => {
    expect(
      clientAddress(incoming({ 'cf-connecting-ip': 'atacante' }), {
        RENDER: 'true',
      }),
    ).toBe('10.0.0.9');
  });
  it('CLIENT_IP_HEADER permite otro proxy de confianza', () => {
    expect(
      clientAddress(incoming({ 'x-real-ip': '2001:db8::1' }), {
        CLIENT_IP_HEADER: 'X-Real-IP',
      }),
    ).toBe('2001:db8::1');
  });
});
