import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadRuntimeConfig,
  stampCooldownOverride,
} from '../../src/server/config';

const environment = {
  DATABASE_URL: 'postgresql://local:local@localhost:5432/loyalty_dev',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'public-test-key',
  CARD_TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
  APP_ORIGIN: 'http://localhost:3000',
};

describe('STACK-001 configuración fullstack', () => {
  it.each(['192.168.33.9', '10.0.0.2', '172.16.0.1', '172.31.255.254'])(
    'MOBILE-001 AC-005 permite HTTP LAN solo en desarrollo: %s',
    (host) => {
      const config = { ...environment, APP_ORIGIN: `http://${host}:3000` };
      expect(
        loadRuntimeConfig({ ...config, NODE_ENV: 'development' }).origin,
      ).toBe(config.APP_ORIGIN);
      for (const mode of ['production', 'test', undefined])
        expect(() => loadRuntimeConfig({ ...config, NODE_ENV: mode })).toThrow(
          'APP_ORIGIN',
        );
    },
  );
  it.each([
    '172.15.0.1',
    '172.32.0.1',
    '192.169.1.1',
    '8.8.8.8',
    '0.0.0.0',
    'private.example',
    '10.example.com',
    '192.168.example.com',
    '172.16.example.com',
  ])(
    'MOBILE-001 AC-005 rechaza HTTP fuera de RFC1918 incluso en desarrollo: %s',
    (host) => {
      expect(() =>
        loadRuntimeConfig({
          ...environment,
          NODE_ENV: 'development',
          APP_ORIGIN: `http://${host}:3000`,
        }),
      ).toThrow('APP_ORIGIN');
    },
  );
  it('en Render usa la URL pública del servicio si no hay otra', () => {
    const render = {
      ...environment,
      APP_ORIGIN: '',
      RENDER_EXTERNAL_URL: 'https://loyalty.onrender.com',
    };
    expect(loadRuntimeConfig(render).origin).toBe(
      'https://loyalty.onrender.com',
    );
    expect(
      loadRuntimeConfig({ ...render, APP_ORIGIN: 'https://tarjetas.example' })
        .origin,
    ).toBe('https://tarjetas.example');
  });
  it('requiere origen explícito y no lo deduce de Host', () => {
    expect(() => loadRuntimeConfig({ ...environment, APP_ORIGIN: '' })).toThrow(
      'APP_ORIGIN',
    );
  });
  it.each([
    'https://example.com/path',
    'https://user:pass@example.com',
    'http://example.com',
    'https://example.com?next=x',
  ])('rechaza origen inseguro o no canónico %s', (origin) => {
    expect(() =>
      loadRuntimeConfig({ ...environment, APP_ORIGIN: origin }),
    ).toThrow('APP_ORIGIN');
  });
  it('acepta desarrollo loopback y producción HTTPS', () => {
    expect(loadRuntimeConfig(environment).origin).toBe('http://localhost:3000');
    expect(
      loadRuntimeConfig({
        ...environment,
        APP_ORIGIN: 'https://loyalty.example',
      }).origin,
    ).toBe('https://loyalty.example');
  });
});

describe('D-06 espera entre sellos de prueba', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());
  const production = { NODE_ENV: 'production' };
  it('en producción usa la espera real si no hay variable de prueba', () => {
    expect(stampCooldownOverride(production)).toBeUndefined();
    expect(
      stampCooldownOverride({ ...production, STAMP_COOLDOWN_MINUTES: '1' }),
    ).toBeUndefined();
  });
  it('TEST_STAMP_COOLDOWN_SECONDS funciona en producción y deja aviso', () => {
    const minutes = stampCooldownOverride({
      ...production,
      TEST_STAMP_COOLDOWN_SECONDS: '8',
    });
    expect((minutes ?? 0) * 60).toBeCloseTo(8);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('MODO DE PRUEBA'),
    );
  });
  it.each(['0', '-1', '8s', '1.5', '3601'])(
    'ignora un valor inválido y conserva la espera real: %s',
    (value) => {
      expect(
        stampCooldownOverride({
          ...production,
          TEST_STAMP_COOLDOWN_SECONDS: value,
        }),
      ).toBeUndefined();
    },
  );
});

describe('modo desarrollo en la versión compilada', () => {
  it('el servidor no usa process.env.NODE_ENV literal: el build lo fija en producción', () => {
    const literal = /process\.env\.NODE_ENV/;
    const offenders = readdirSync('src/server')
      .filter((file) => file.endsWith('.ts'))
      .filter((file) =>
        literal.test(
          readFileSync(`src/server/${file}`, 'utf8').replace(
            /\/\*[\s\S]*?\*\/|\/\/.*$/gm,
            '',
          ),
        ),
      );
    expect(offenders).toEqual([]);
  });
});
