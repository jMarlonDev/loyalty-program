import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import {
  type Browser,
  expect,
  type Locator,
  type Page,
  type TestInfo,
  test,
} from '@playwright/test';
import { BrowserQRCodeReader } from '@zxing/browser';
import { DecodeHintType } from '@zxing/library';

const useHttps = process.env.LOYALTY_BROWSER_HTTPS === '1';
const origin = useHttps ? 'https://127.0.0.1:3102' : 'http://127.0.0.1:3100';
const staffCookies = useHttps ? '__Host-loyalty-' : 'loyalty-';
const customerCookie = useHttps
  ? '__Host-loyalty_customer'
  : 'loyalty_customer_dev';
const password = 'Prueba-123456';

async function accessible(page: Page) {
  // Espera los fundidos de entrada: a mitad de uno axe mide colores mezclados
  // con el fondo y reporta contrastes falsos (pasaba en el runner lento del CI).
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => {
          const effect = animation.effect;
          return (
            effect instanceof KeyframeEffect &&
            effect.getComputedTiming().iterations !==
              Number.POSITIVE_INFINITY &&
            effect.getKeyframes().some((frame) => 'opacity' in frame)
          );
        })
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    result.violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map(({ target, failureSummary }) => ({
        target,
        failureSummary,
      })),
    })),
  ).toEqual([]);
}
async function fitsScreen(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
/** Lee los píxeles del QR dibujado, como haría la cámara de otro celular. */
async function decodeQr(qr: Locator) {
  let failure: unknown;
  const modules = await qr.evaluate(
    (svg) => (svg as SVGSVGElement).viewBox.baseVal.width,
  );
  // Píxeles enteros por módulo: sin bordes difusos la lectura no depende del azar.
  for (const scale of [8, 5, 12]) {
    const size = modules * scale;
    const pixels = await qr.evaluate(async (svg, side) => {
      const url = URL.createObjectURL(
        new Blob([new XMLSerializer().serializeToString(svg)], {
          type: 'image/svg+xml',
        }),
      );
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = side;
        canvas.height = side;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('QR canvas is unavailable');
        context.imageSmoothingEnabled = false;
        context.drawImage(image, 0, 0, side, side);
        const { data } = context.getImageData(0, 0, side, side);
        // Un canal por píxel: el QR es blanco y negro.
        return Array.from({ length: side * side }, (_, i) =>
          (data[i * 4] ?? 0) > 127 ? '1' : '0',
        ).join('');
      } finally {
        URL.revokeObjectURL(url);
      }
    }, size);
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    for (let i = 0; i < pixels.length; i++)
      if (pixels[i] === '0') data.fill(0, i * 4, i * 4 + 3);
    const canvas = {
      width: size,
      height: size,
      getContext: () => ({ getImageData: () => ({ data }) }),
    } as unknown as HTMLCanvasElement;
    for (const hint of [DecodeHintType.PURE_BARCODE, DecodeHintType.TRY_HARDER])
      try {
        return new BrowserQRCodeReader(new Map([[hint, true]]))
          .decodeFromCanvas(canvas)
          .getText();
      } catch (error) {
        failure = error;
      }
  }
  throw failure;
}
/** Otro dispositivo: navegador sin cookies compartidas. */
async function device(browser: Browser, page: Page, testInfo: TestInfo) {
  const mobile = testInfo.project.name === 'mobile';
  const context = await browser.newContext({
    baseURL: origin,
    ignoreHTTPSErrors: useHttps,
    viewport: page.viewportSize() ?? undefined,
    isMobile: mobile,
    hasTouch: mobile,
    permissions: ['camera'],
  });
  return { context, page: await context.newPage() };
}

test('portada, acceso y cabeceras de seguridad', async ({ page }) => {
  const response = await page.goto('/');
  const headers = response?.headers() ?? {};
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('SAMEORIGIN');
  expect(headers['permissions-policy']).toContain('camera=(self)');
  await expect(
    page.getByRole('heading', { name: /Un buen motivo/ }),
  ).toBeVisible();
  await fitsScreen(page);
  await accessible(page);
  // La portada solo ofrece «Iniciar sesión» (encabezado y hero).
  await expect(page.getByRole('link', { name: 'Iniciar sesión' })).toHaveCount(
    2,
  );
  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Iniciar sesión' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Qué gusto verte.' }),
  ).toBeVisible();
  await page.getByLabel('Correo electrónico').fill('nadie@example.test');
  await page.getByLabel('Contraseña', { exact: true }).fill('incorrecta');
  await page
    .getByRole('button', { name: 'Iniciar sesión', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText(
    'Correo o contraseña incorrectos',
  );
  await fitsScreen(page);
  await accessible(page);
});

test('dueño, empleado y cliente: alta, sello, premio y canje en vivo', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(180000);
  const suffix = randomUUID().slice(0, 8);

  // Dueño: cuenta, restaurante y tarjeta.
  // La portada solo ofrece «Iniciar sesión»: el alta del negocio entra por su enlace.
  await page.goto('/auth?mode=signup&next=%2Fapp%3Fonboarding%3Dbusiness');
  await page.getByLabel('Nombre completo').fill('Dueña de prueba');
  await page.getByLabel('Correo electrónico').fill(`duena-${suffix}@mail.test`);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
  await expect(page.getByLabel('Nombre del restaurante')).toBeVisible();
  // Un dueño sin negocio que entra a /app sin el parámetro de alta también lo crea.
  await page.goto('/app');
  await page
    .getByLabel('Nombre del restaurante', { exact: true })
    .fill(`Negocio ${suffix}`);
  await page
    .getByRole('button', { name: 'Crear restaurante', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Crear mi primera tarjeta', exact: true })
    .click();
  await page.getByLabel('Nombre de la tarjeta').fill(`Club ${suffix}`);
  // Un sello basta: la espera entre sellos (4 h) es la real.
  await page.getByLabel('Sellos para ganar').fill('1');
  await page.getByLabel('Recompensa', { exact: true }).fill('Café de la casa');
  await page
    .getByRole('button', { name: 'Crear tarjeta', exact: true })
    .click();
  const programUrl = await decodeQr(
    page.getByRole('img', {
      name: 'QR para que tus clientes se inscriban',
      exact: true,
    }),
  );
  expect(programUrl).toMatch(new RegExp(`^${origin}/join/`));
  await accessible(page);
  const cookies = (await page.context().cookies()).filter((cookie) =>
    cookie.name.startsWith(staffCookies),
  );
  expect(cookies.length).toBeGreaterThanOrEqual(2);
  expect(cookies.every((cookie) => cookie.httpOnly)).toBe(true);
  expect(cookies.every((cookie) => cookie.secure === useHttps)).toBe(true);

  await page.getByRole('button', { name: 'Empleados', exact: true }).click();
  await page.getByRole('button', { name: 'Generar invitación' }).click();
  const invitationUrl = await decodeQr(
    page.getByRole('img', { name: 'QR de invitación', exact: true }),
  );
  expect(invitationUrl).toContain(`${origin}/join-staff#token=`);

  const staff = await device(browser, page, testInfo);
  const client = await device(browser, page, testInfo);
  try {
    // Empleado: se une con el QR y la cámara funciona.
    const employee = staff.page;
    await employee.goto(invitationUrl);
    await employee.getByLabel('Nombre completo').fill('Empleado de prueba');
    await employee
      .getByLabel('Correo electrónico')
      .fill(`empleado-${suffix}@mail.test`);
    await employee.getByLabel('Contraseña', { exact: true }).fill(password);
    await employee
      .getByRole('button', { name: 'Crear cuenta y unirme' })
      .click();
    await expect(
      employee.getByRole('heading', { name: 'Una visita, un sello' }),
    ).toBeVisible();
    await expect(
      employee.getByRole('button', { name: 'Sucursales', exact: true }),
    ).toHaveCount(0);
    await employee
      .getByRole('button', { name: 'Escanear QR del cliente' })
      .click();
    await expect(employee.getByText('Buscando un código QR…')).toBeVisible();

    // Cliente: solo el teléfono.
    const customer = client.page;
    const sockets: string[] = [];
    const events: string[] = [];
    customer.on('websocket', (socket) => {
      sockets.push(socket.url());
      socket.on('framereceived', ({ payload }) => events.push(String(payload)));
    });
    await customer.goto(programUrl);
    await customer.getByLabel('Teléfono', { exact: true }).fill('3005550101');
    await customer.getByRole('button', { name: 'Obtener mi tarjeta' }).click();
    await expect(customer).toHaveURL(/\/cards\?card=/);
    await expect(
      customer.getByRole('img', { name: '0 de 1 sellos', exact: true }),
    ).toBeVisible();
    const session = (await client.context.cookies()).find(
      (cookie) => cookie.name === customerCookie,
    );
    expect(session).toMatchObject({ httpOnly: true, secure: useHttps });
    const cardQr = customer.getByRole('img', {
      name: 'QR de tu tarjeta',
      exact: true,
    });
    await expect(cardQr).toBeVisible();
    await accessible(customer);
    await fitsScreen(customer);
    await expect
      .poll(() => events.some((event) => event.includes('"subscribed"')))
      .toBe(true);
    expect(sockets[0]).toMatch(useHttps ? /^wss:/ : /^ws:/);

    // Sello: escanear basta, y la tarjeta cambia sin recargar.
    const scanUrl = await decodeQr(cardQr);
    expect(scanUrl).toContain(`${origin}/scan#token=`);
    await employee.goto(scanUrl);
    await expect(employee.getByRole('status')).toContainText(
      '¡Sello agregado!',
    );
    await expect
      .poll(() => events.some((event) => event.includes('"event_id"')))
      .toBe(true);
    // En PC el QR del premio está en una ventana que abre «Ver QR»; en móvil
    // sigue en línea. La ventana vuelve inerte el resto de la página.
    const wide = (customer.viewportSize()?.width ?? 0) > 900;
    const rewardQr = customer.getByRole('img', {
      name: 'QR de tu premio',
      exact: true,
    });
    if (wide) {
      await customer
        .getByRole('button', { name: 'Ver QR' })
        .first()
        .click({ timeout: 20000 });
    }
    await expect(rewardQr).toBeVisible({ timeout: 20000 });
    await accessible(customer);
    const rewardUrl = await decodeQr(rewardQr);
    if (wide) {
      await customer.keyboard.press('Escape');
      await expect(rewardQr).toHaveCount(0);
    }

    // Un segundo escaneo inmediato respeta la espera entre sellos.
    await employee.goto('/app');
    await employee.goto(await decodeQr(cardQr));
    await expect(employee.getByRole('alert').first()).toBeVisible();
    await expect(employee.getByText('¡Sello agregado!')).toHaveCount(0);

    // Premio: canje de un solo uso.
    expect(rewardUrl).toContain(`${origin}/reward#`);
    await employee.goto(rewardUrl);
    await employee
      .getByLabel('Confirmo que entregué el premio al cliente.')
      .check();
    await employee.getByRole('button', { name: 'Confirmar entrega' }).click();
    await expect(employee.getByText(/^Premio canjeado/)).toBeVisible();
    await accessible(employee);
    await fitsScreen(employee);
    await expect(rewardQr).toHaveCount(0, { timeout: 20000 });

    // El cliente ve el premio entregado en su historial.
    await customer.getByText('Historial', { exact: true }).first().click();
    await expect(customer.getByText('Entregado').first()).toBeVisible({
      timeout: 20000,
    });
  } finally {
    await client.context.close();
    await staff.context.close();
  }
});
