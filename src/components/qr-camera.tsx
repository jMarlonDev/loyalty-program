import { Keyboard, RotateCcw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorNotice } from './common';
import { Button } from './ui/button';

interface NativeDetector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
/** Lector QR del propio navegador (Chrome en Android): no descarga nada. */
async function nativeDetector(): Promise<NativeDetector | null> {
  const Detector = (
    globalThis as unknown as {
      BarcodeDetector?: {
        new (options: { formats: string[] }): NativeDetector;
        getSupportedFormats(): Promise<string[]>;
      };
    }
  ).BarcodeDetector;
  try {
    if (!(await Detector?.getSupportedFormats())?.includes('qr_code'))
      return null;
    return Detector ? new Detector({ formats: ['qr_code'] }) : null;
  } catch {
    return null;
  }
}

export function QrCamera({
  onRead,
  onClose,
  onManual,
}: {
  onRead: (value: string) => void;
  onClose: () => void;
  /** Opcional: abre la entrada manual del código (si la pantalla la ofrece). */
  onManual?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<Error | null>(null);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setError(null);
    setReady(false);
    setAttempt((value) => value + 1);
  }, []);
  const read = useRef(onRead);
  const close = useRef(onClose);
  const onManualRef = useRef(onManual);
  onManualRef.current = onManual;
  read.current = onRead;
  close.current = onClose;
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt reinicia la cámara al reintentar
  useEffect(() => {
    let disposed = false;
    let controls: { stop: () => void } | undefined;
    let stream: MediaStream | undefined;
    const stop = () => {
      disposed = true;
      controls?.stop();
      stream?.getTracks().forEach((track) => {
        track.stop();
      });
    };
    const visibility = () => {
      if (document.hidden) {
        stop();
        close.current();
      }
    };
    document.addEventListener('visibilitychange', visibility);
    async function start() {
      try {
        if (
          window.isSecureContext === false ||
          !navigator.mediaDevices?.getUserMedia
        )
          throw Object.assign(new Error('insecure'), {
            name: 'InsecureContext',
          });
        // El lector se prepara mientras la persona acepta el permiso de cámara.
        const reader = nativeDetector().then(async (native) => ({
          native,
          zxing: native ? null : await import('@zxing/browser'),
        }));
        reader.catch(() => undefined);
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
        } catch (cause) {
          const name = (cause as { name?: string } | null)?.name;
          // Sin cámara trasera: reintenta con cualquier cámara.
          if (name !== 'NotFoundError' && name !== 'OverconstrainedError')
            throw cause;
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
        if (disposed || !video.current) {
          stop();
          return;
        }
        const { native, zxing } = await reader;
        if (disposed || !video.current) {
          stop();
          return;
        }
        if (native || !zxing) {
          const element = video.current;
          element.srcObject = stream;
          await element.play();
          if (disposed) return;
          setReady(true);
          const scan = async () => {
            if (disposed) return;
            const [code] =
              (await native?.detect(element).catch(() => [])) ?? [];
            if (disposed) return;
            if (code?.rawValue) {
              stop();
              read.current(code.rawValue);
              return;
            }
            setTimeout(() => void scan(), 120);
          };
          void scan();
          return;
        }
        controls = await new zxing.BrowserQRCodeReader().decodeFromStream(
          stream,
          video.current,
          (result, _error, currentControls) => {
            if (disposed || !result) return;
            currentControls.stop();
            stop();
            read.current(result.getText());
          },
        );
        if (disposed) controls.stop();
        else setReady(true);
      } catch (cause) {
        if (disposed) return;
        stop();
        const name =
          typeof cause === 'object' && cause !== null && 'name' in cause
            ? String(cause.name)
            : '';
        const messages: Record<string, string> = {
          InsecureContext:
            'La cámara necesita HTTPS. Abre la app con https:// o por el túnel.',
          NotAllowedError:
            'Permiso de cámara denegado. Actívalo en el candado de la barra de direcciones (Permisos > Cámara) o en los ajustes del navegador y pulsa Reintentar.',
          NotFoundError: 'No encontramos ninguna cámara en este dispositivo.',
          OverconstrainedError:
            'No encontramos ninguna cámara compatible en este dispositivo.',
          NotReadableError:
            'La cámara está en uso por otra aplicación. Ciérrala y pulsa Reintentar.',
        };
        setError(
          new Error(
            messages[name] ??
              'No pudimos abrir la cámara. Pulsa Reintentar o ingresa el código a mano.',
          ),
        );
        if (name === 'InsecureContext') onManualRef.current?.();
      }
    }
    void start();
    return () => {
      stop();
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [attempt]);
  // En el móvil el visor cubre la pantalla: el código a mano queda debajo,
  // así que se cierra la cámara para mostrarlo.
  const manual = onManual
    ? () => {
        onManual();
        onClose();
      }
    : undefined;
  return (
    <section className="qr-scanner" aria-label="Escáner de QR">
      <div className="qr-scanner-head">
        <h2>Escanea el QR del cliente</h2>
        <p>
          Enfoca el QR de la tarjeta para sellar o el del premio para
          entregarlo.
        </p>
      </div>
      {error ? (
        <div className="qr-scanner-error">
          <ErrorNotice error={error} />
          <div className="button-row">
            <Button onClick={retry}>
              <RotateCcw size={17} strokeWidth={1.75} />
              Reintentar
            </Button>
            {manual && (
              <Button variant="secondary" onClick={manual}>
                <Keyboard size={17} strokeWidth={1.75} />
                Ingresar el código a mano
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="qr-viewport">
          <video
            ref={video}
            className="qr-video"
            muted
            playsInline
            autoPlay
            aria-label="Vista de la cámara para escanear QR"
          />
          <span className="qr-frame" aria-hidden="true" />
          <p className="qr-status" role="status">
            {ready ? 'Buscando un código QR…' : 'Abriendo la cámara…'}
          </p>
        </div>
      )}
      <div className="qr-controls">
        {manual && !error && (
          <Button variant="secondary" onClick={manual}>
            <Keyboard size={17} strokeWidth={1.75} />
            Código a mano
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>
          <X size={17} strokeWidth={1.75} />
          Cerrar cámara
        </Button>
      </div>
    </section>
  );
}
