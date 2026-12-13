import {
  ArrowLeft,
  Expand,
  Gift,
  Phone,
  Printer,
  ScanLine,
  Stamp,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Brand, ErrorNotice, Loading } from '../components/common';
import { Button } from '../components/ui/button';
import { useResource } from '../lib/api';
import { useAppOrigin } from '../lib/public-config';
import type { Program } from '../lib/types';

/**
 * Pantalla del QR de inscripción para exponer en el local (tableta, monitor o
 * impresión). El QR solo inscribe: no da sellos.
 */
export function LocalQrPage({
  code,
  initialProgram,
}: {
  code: string;
  initialProgram?: Program;
}) {
  const program = useResource<Program>(
    `/public/programs/${encodeURIComponent(code)}`,
    { initialData: initialProgram },
  );
  const config = useAppOrigin();
  const url = config.origin
    ? `${config.origin}/join/${encodeURIComponent(code)}`
    : '';
  const data = program.data;
  function fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }
  return (
    <div className="public-page local-qr-page">
      <header>
        <Brand />
        <a className="text-link" href="/app">
          <ArrowLeft size={17} />
          Volver al panel
        </a>
      </header>
      <main id="main-content" className="local-qr">
        {program.isLoading || config.isLoading ? (
          <Loading label="Preparando el QR…" />
        ) : program.error || !data ? (
          <ErrorNotice
            error={program.error ?? new Error('No encontramos esta tarjeta.')}
            retry={() => void program.refetch()}
          />
        ) : (
          <>
            <section
              className="local-qr-story"
              style={{
                background: data.background_color,
                color: data.text_color,
              }}
            >
              {data.restaurant_name && (
                <p className="local-qr-place">{data.restaurant_name}</p>
              )}
              <h1>{data.name}</h1>
              <p className="local-qr-lead">
                Escanea el código y obtén tu tarjeta de sellos.
              </p>
              <ol className="local-qr-steps">
                <li>
                  <ScanLine size={22} strokeWidth={1.75} aria-hidden="true" />
                  Escanea el QR con la cámara de tu celular.
                </li>
                <li>
                  <Phone size={22} strokeWidth={1.75} aria-hidden="true" />
                  Escribe tu teléfono. Nada más.
                </li>
                <li>
                  <Stamp size={22} strokeWidth={1.75} aria-hidden="true" />
                  Suma un sello en cada visita.
                </li>
              </ol>
              <p className="local-qr-reward">
                <Gift size={22} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Con {data.stamps_required} sellos:{' '}
                  <strong>{data.reward_description}</strong>
                </span>
              </p>
            </section>
            <section className="local-qr-code" aria-label="QR de inscripción">
              <ErrorNotice
                error={config.error}
                retry={() => void config.refetch()}
              />
              {url && (
                <>
                  <div className="local-qr-image">
                    <QRCodeSVG
                      value={url}
                      size={512}
                      marginSize={2}
                      level="M"
                      title="QR para que tus clientes se inscriban"
                      aria-label="QR para que tus clientes se inscriban"
                    />
                  </div>
                  <p className="local-qr-caption">Escanéame</p>
                  <a className="local-qr-link" href={url}>
                    {url}
                  </a>
                </>
              )}
              <div className="local-qr-actions">
                <Button variant="secondary" onClick={() => window.print()}>
                  <Printer size={17} strokeWidth={1.75} />
                  Imprimir
                </Button>
                <Button variant="secondary" onClick={fullscreen}>
                  <Expand size={17} strokeWidth={1.75} />
                  Pantalla completa
                </Button>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
