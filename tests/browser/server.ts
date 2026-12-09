import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { type IncomingMessage, request as proxyRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestDatabase } from '../../backend/tests/helpers/database';

// Cuentas locales (AUTH_PROVIDER=local) sobre un PostgreSQL temporal. Con
// --https se imita Render: TLS en un proxy que fija CF-Connecting-IP, y el
// origen público llega solo por RENDER_EXTERNAL_URL.
const useHttps = process.env.LOYALTY_BROWSER_HTTPS === '1';
const production = process.env.LOYALTY_BROWSER_PRODUCTION === '1';
const origin = useHttps ? 'https://127.0.0.1:3102' : 'http://127.0.0.1:3100';
const database = await createTestDatabase();

const env: NodeJS.ProcessEnv = {
  ...process.env,
  DATABASE_URL: database.pool.options.connectionString,
  AUTH_PROVIDER: 'local',
  SUPABASE_URL: '',
  SUPABASE_PUBLISHABLE_KEY: '',
  CARD_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32),
  PUBLIC_URL: '',
  APP_ORIGIN: useHttps ? '' : origin,
  ...(useHttps ? { RENDER: 'true', RENDER_EXTERNAL_URL: origin } : {}),
  PORT: '3100',
  HOST: '127.0.0.1',
  // Sin HTTPS no hay cookies Secure: solo el modo desarrollo lo admite.
  NODE_ENV: production && useHttps ? 'production' : 'development',
};
const child = spawn(
  process.execPath,
  production
    ? ['.output/server/index.mjs']
    : [
        'node_modules/vite/bin/vite.js',
        '--host',
        '127.0.0.1',
        '--port',
        '3100',
        '--strictPort',
      ],
  { env, stdio: 'inherit' },
);

let certificateDirectory: string | undefined;
let tlsProxy: ReturnType<typeof createHttpsServer> | undefined;
if (useHttps) {
  certificateDirectory = await mkdtemp(join(tmpdir(), 'loyalty-browser-tls-'));
  const key = join(certificateDirectory, 'key.pem');
  const cert = join(certificateDirectory, 'cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1,DNS:localhost',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  );
  const forward = (req: IncomingMessage) =>
    proxyRequest({
      hostname: '127.0.0.1',
      port: 3100,
      path: req.url,
      method: req.method,
      headers: {
        ...req.headers,
        'x-forwarded-proto': 'https',
        'cf-connecting-ip': '203.0.113.7',
      },
    });
  tlsProxy = createHttpsServer(
    { key: await readFile(key), cert: await readFile(cert) },
    (req, res) => {
      const forwarded = forward(req);
      forwarded.on('response', (upstream) => {
        res.writeHead(upstream.statusCode ?? 502, upstream.headers);
        upstream.pipe(res);
      });
      forwarded.on('error', () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.pipe(forwarded);
    },
  );
  tlsProxy.on('upgrade', (req, socket, head) => {
    const forwarded = forward(req);
    forwarded.on('upgrade', (upstream, upstreamSocket, upstreamHead) => {
      const lines: string[] = [];
      for (let i = 0; i < upstream.rawHeaders.length; i += 2)
        lines.push(`${upstream.rawHeaders[i]}: ${upstream.rawHeaders[i + 1]}`);
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`,
      );
      upstreamSocket.write(head);
      socket.write(upstreamHead);
      upstreamSocket.pipe(socket).pipe(upstreamSocket);
      upstreamSocket.on('error', () => socket.destroy());
      socket.on('error', () => upstreamSocket.destroy());
    });
    forwarded.on('response', () => socket.destroy());
    forwarded.on('error', () => socket.destroy());
    forwarded.end();
  });
  await new Promise<void>((resolve) =>
    tlsProxy?.listen(3102, '127.0.0.1', resolve),
  );
}

let stopping = false;
let cleanupPromise: Promise<void> | undefined;
function cleanup() {
  cleanupPromise ??= releaseFixtures();
  return cleanupPromise;
}
async function releaseFixtures() {
  stopping = true;
  const childClosed = new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const timeout = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.once('exit', () => {
      clearTimeout(timeout);
      resolve();
    });
  });
  child.kill('SIGTERM');
  if (certificateDirectory)
    await rm(certificateDirectory, { recursive: true, force: true });
  if (tlsProxy)
    await new Promise<void>((resolve) => {
      tlsProxy?.close(() => resolve());
      tlsProxy?.closeAllConnections();
    });
  // Primero el servidor: mientras viva mantiene conexiones a la base.
  await childClosed;
  await database.cleanup();
}
process.on('SIGTERM', () => void cleanup().finally(() => process.exit(0)));
process.on('SIGINT', () => void cleanup().finally(() => process.exit(0)));
child.once('exit', (code) => {
  if (!stopping) void cleanup().finally(() => process.exit(code ?? 1));
});
