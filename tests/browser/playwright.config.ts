import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const useHttps = process.env.LOYALTY_BROWSER_HTTPS === '1';
const origin = useHttps ? 'https://127.0.0.1:3102' : 'http://127.0.0.1:3100';
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  expect: { timeout: 10000 },
  // En CI: un reintento para fallos intermitentes del runner, y el reportero
  // `github`, que deja cada error como anotación visible sin abrir los logs.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  outputDir: '../../test-results',
  use: {
    channel: 'chromium',
    baseURL: origin,
    ignoreHTTPSErrors: useHttps,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Cámara simulada: comprueba el permiso y el contexto seguro.
    launchOptions: {
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
      ],
    },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    command: 'node --import tsx tests/browser/server.ts',
    url: origin,
    ignoreHTTPSErrors: useHttps,
    reuseExistingServer: false,
    timeout: 120000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10000 },
  },
});
