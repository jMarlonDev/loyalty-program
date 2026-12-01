import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { nitro } from 'nitro/vite';
import { defineConfig, loadEnv } from 'vite';

// D-08: el host de PUBLIC_URL (túnel o IP con mkcert) debe estar permitido en dev.
const env = loadEnv('development', process.cwd(), '');
const publicHost = (() => {
  try {
    return new URL(env.PUBLIC_URL ?? '').hostname;
  } catch {
    return undefined;
  }
})();

export default defineConfig({
  server: publicHost ? { allowedHosts: [publicHost] } : {},
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    nitro({
      preset: 'node-server',
      plugins: ['./src/server/nitro-close.ts'],
      serverDir: './server',
      features: { websocket: true },
    }),
    react(),
  ],
});
