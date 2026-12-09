import { isIP } from 'node:net';

/**
 * IP de la persona que hace la petición. Detrás de un proxy la conexión siempre
 * viene de él, y los límites por IP serían comunes a todos los clientes.
 *
 * En Render el tráfico entra por Cloudflare, que sobrescribe CF-Connecting-IP.
 * X-Forwarded-For no sirve: el navegador puede enviar su propio primer valor.
 */
export function clientAddress(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const header =
    env.CLIENT_IP_HEADER?.trim() ||
    (env.RENDER === 'true' ? 'cf-connecting-ip' : '');
  const forwarded = header ? request.headers.get(header)?.trim() : undefined;
  if (forwarded && isIP(forwarded)) return forwarded;
  const incoming = request as Request & {
    ip?: string;
    context?: { clientAddress?: string };
  };
  return incoming.context?.clientAddress ?? incoming.ip;
}
