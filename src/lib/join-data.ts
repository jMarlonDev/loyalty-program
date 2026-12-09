import { createServerFn } from '@tanstack/react-start';
import type { Program } from './types';

export interface JoinData {
  /** null: no se pudo leer en el servidor; el navegador lo pide y muestra el error. */
  program: Program | null;
  /** El dispositivo trae cookie de cliente: quizá ya tiene su tarjeta. */
  hasSession: boolean;
}

/**
 * Datos del QR de inscripción resueltos en el servidor: el celular recibe el
 * formulario ya pintado en el primer HTML, sin esperar al JS ni a la API.
 */
export const loadJoinData = createServerFn({ method: 'GET' })
  .validator((code: string) => String(code).slice(0, 200))
  .handler(async ({ data: code }): Promise<JoinData> => {
    const [{ getRequest }, { handleApi }, { hasCustomerCookie }] =
      await Promise.all([
        import('@tanstack/react-start/server'),
        import('../server/runtime'),
        import('../server/customer-cookie'),
      ]);
    const incoming = getRequest() as Request & {
      ip?: string;
      context?: { clientAddress?: string };
    };
    const hasSession = hasCustomerCookie(incoming);
    try {
      const response = await handleApi(
        // Conserva la IP real: el límite de solicitudes es por dirección.
        Object.assign(
          new Request(
            new URL(
              `/api/v1/public/programs/${encodeURIComponent(code)}`,
              incoming.url,
            ),
          ),
          {
            context: {
              clientAddress: incoming.context?.clientAddress ?? incoming.ip,
            },
          },
        ),
      );
      if (!response.ok) return { program: null, hasSession };
      const body = (await response.json()) as { data: Program };
      return { program: body.data, hasSession };
    } catch {
      return { program: null, hasSession };
    }
  });
