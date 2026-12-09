import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { nitro } from 'nitro/vite';
import { defineConfig, loadEnv } from 'vite';

// D-08: el host de PUBLIC_URL (túnel o IP con mkcert) debe estar permitido en dev.
const env = loadEnv('development', process.cwd(), '');
const publicUrl = (() => {
  try {
    return new URL(env.PUBLIC_URL ?? '');
  } catch {
    return undefined;
  }
})();
const publicHost = publicUrl?.hostname;

// HTTPS en dev (npm run dev:https): certificados de mkcert si existen.
// Rutas por DEV_HTTPS_CERT / DEV_HTTPS_KEY o .cache/certs/dev.pem y dev-key.pem.
const certPath = resolve(env.DEV_HTTPS_CERT || '.cache/certs/dev.pem');
const keyPath = resolve(env.DEV_HTTPS_KEY || '.cache/certs/dev-key.pem');
const https =
  process.env.DEV_HTTPS === '1' && existsSync(certPath) && existsSync(keyPath)
    ? { cert: readFileSync(certPath), key: readFileSync(keyPath) }
    : undefined;

// Túnel (cloudflared): HMR por el puerto 443 cuando PUBLIC_URL es https y no es la LAN.
const viaTunnel =
  publicUrl?.protocol === 'https:' &&
  /\.trycloudflare\.com$/.test(publicHost ?? '');

const server = {
  ...(publicHost
    ? { allowedHosts: [publicHost, '.trycloudflare.com'] }
    : { allowedHosts: ['.trycloudflare.com'] }),
  ...(https ? { https } : {}),
  ...(viaTunnel ? { hmr: { clientPort: 443 } } : {}),
};

export default defineConfig({
  server,
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    nitro({
      preset: 'node-server',
      plugins: ['./src/server/nitro-close.ts'],
      serverDir: './server',
      features: { websocket: true },
      // gzip y brotli precalculados: el celular descarga ~1/4 del tamaño.
      compressPublicAssets: { gzip: true, brotli: true },
      // La API añade las suyas en operations.ts. La cámara solo para esta app.
      routeRules: {
        '/**': {
          headers: {
            'Strict-Transport-Security': 'max-age=15552000',
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'SAMEORIGIN',
            'Referrer-Policy': 'strict-origin-when-cross-origin',
            'Permissions-Policy':
              'camera=(self), microphone=(), geolocation=()',
          },
        },
        '/api/**': { headers: { 'Referrer-Policy': 'no-referrer' } },
      },
    }),
    react(),
  ],
});
