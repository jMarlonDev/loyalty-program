import { Camera, Check, Gift, QrCode, ScanLine } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { ErrorNotice, Field, PageTitle } from '../components/common';
import { LoyaltyCard } from '../components/loyalty-card';
import { QrCamera } from '../components/qr-camera';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useAction } from '../lib/api';
import {
  clearPendingScan,
  inferScanPurpose,
  parseCardScan,
  type ScanPurpose,
} from '../lib/card-qr';
import { useAppOrigin } from '../lib/public-config';
import type { ScanResult } from '../lib/types';
import { useDesktop } from '../lib/use-desktop';

const lastLocationKey = 'loyalty:last-location';

function readLastLocation() {
  try {
    return localStorage.getItem(lastLocationKey) ?? '';
  } catch {
    return '';
  }
}

function friendlyError(error: unknown): Error | null {
  if (!error) return null;
  const code = (error as { code?: string }).code;
  const message = error instanceof Error ? error.message : '';
  if (code === 'CARD_QR_EXPIRED')
    return new Error(
      message ||
        'Este QR ya venció. Pide al cliente que abra su tarjeta para mostrar el QR actual.',
    );
  if (code === 'STAMP_COOLDOWN')
    return new Error(
      message ||
        'Este cliente ya recibió un sello hace poco en esta sucursal. Intenta de nuevo más tarde.',
    );
  if (code === 'FORBIDDEN' || (error as { status?: number }).status === 403)
    return new Error(
      message ||
        'No tienes una sucursal asignada. Pide al dueño que te vincule a una sucursal.',
    );
  if (
    code === 'REWARD_ALREADY_REDEEMED' ||
    code === 'VOUCHER_CONSUMED' ||
    /ya fue usado/i.test(message)
  )
    return new Error('Este premio ya fue usado.');
  if (code === 'VOUCHER_EXPIRED')
    return new Error(
      message || 'El comprobante ha caducado. Solicita uno nuevo.',
    );
  return error instanceof Error ? error : new Error('No pudimos completar.');
}

function LocationPicker({
  locations,
  value,
  onChange,
}: {
  locations: { id: string; name: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (locations.length === 1) return <p>Sucursal: {locations[0].name}</p>;
  if (locations.length < 2) return null;
  return (
    <Field label="Sucursal">
      {(id) => (
        <select
          id={id}
          className="input"
          value={value}
          required
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="" disabled>
            Elige la sucursal
          </option>
          {locations.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function OperationsPanel({
  restaurantId,
  initialToken,
  initialPurpose = 'card',
  canManage: _canManage,
}: {
  restaurantId: string;
  initialToken?: string;
  initialPurpose?: ScanPurpose;
  canManage?: boolean;
}) {
  const appOrigin = useAppOrigin();
  const desktop = useDesktop();
  const scanAction = useAction<ScanResult>();
  const purchaseAction = useAction<ScanResult>();
  const redeemAction = useAction<ScanResult>();
  const resendAction = useAction<{
    token: string;
    expires_at: string | null;
    whatsapp_url: string;
  }>();
  const [token, setToken] = useState(initialToken ?? '');
  const [purpose, setPurpose] = useState<ScanPurpose>(initialPurpose);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanError, setScanError] = useState<Error | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [stamped, setStamped] = useState(false);
  const [resultPurpose, setResultPurpose] = useState<ScanPurpose>('card');
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [opError, setOpError] = useState<unknown>(null);
  const [chosenLocation, setChosenLocation] = useState(readLastLocation);
  const manual = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (desktop && manual.current) manual.current.open = true;
  }, [desktop]);
  const autoLookup = useRef(false);
  const lookupRef = useRef<(value: string, kind: ScanPurpose) => Promise<void>>(
    async () => {},
  );

  useEffect(() => {
    if (initialToken && !autoLookup.current) {
      autoLookup.current = true;
      void lookupRef.current(initialToken, initialPurpose);
    }
  }, [initialToken, initialPurpose]);

  async function lookupValue(value: string, kind: ScanPurpose = purpose) {
    if (scanAction.isPending || purchaseAction.isPending) return;
    const inferred = inferScanPurpose(value, window.location.origin);
    const parsed = parseCardScan(
      value,
      window.location.origin,
      restaurantId,
      appOrigin.origin,
      inferred ?? kind,
    );
    setScanError(null);
    setOpError(null);
    setResult(null);
    setMessage('');
    setWhatsapp('');
    setConfirm(false);
    setStamped(false);
    if (!parsed) {
      setScanError(new Error('Escanea o pega un código válido.'));
      return;
    }
    const resolved = parsed.purpose ?? kind;
    setToken(parsed.token);
    setPurpose(resolved);
    setResultPurpose(resolved);
    try {
      const scanned = await scanAction.mutateAsync({
        path: '/operator/scans',
        body: {
          restaurant_id: restaurantId,
          token: parsed.token,
          purpose: resolved,
        },
      });
      setResult(scanned);
      clearPendingScan();
      // Escanear la tarjeta es registrar la visita. Solo se pregunta la
      // sucursal la primera vez a quien trabaja en varias.
      if (
        resolved === 'card' &&
        scanned.allowed_actions.includes('purchase') &&
        (!scanned.locations?.length || resolveLocation(scanned))
      )
        await registerStamp(scanned, parsed.token);
    } catch (error) {
      setResult(null);
      setOpError(error);
    }
  }
  lookupRef.current = lookupValue;

  function resolveLocation(scanned: ScanResult | null) {
    const options = scanned?.locations ?? [];
    if (options.length === 1) return options[0].id;
    return options.some((item) => item.id === chosenLocation)
      ? chosenLocation
      : '';
  }
  function chooseLocation(id: string) {
    setChosenLocation(id);
    try {
      localStorage.setItem(lastLocationKey, id);
    } catch {}
  }
  const locations = result?.locations ?? [];
  const locationId = resolveLocation(result);

  async function registerStamp(scanned: ScanResult, value: string) {
    const location = resolveLocation(scanned);
    setMessage('');
    setOpError(null);
    try {
      const next = await purchaseAction.mutateAsync({
        path: '/operator/purchases',
        body: {
          restaurant_id: restaurantId,
          token: value,
          ...(location ? { location_id: location } : {}),
        },
      });
      // El premio se entrega con su propio QR, no con el de la tarjeta.
      setResult({
        card: next.card,
        phone_masked: scanned.phone_masked,
        locations: scanned.locations,
        reward: null,
        allowed_actions: [],
      });
      setStamped(true);
      setToken('');
      setMessage(
        next.card.rewards.some((item) => item.status === 'available')
          ? '¡Sello agregado! El cliente tiene un premio: escanea el QR del premio para entregarlo.'
          : '¡Sello agregado!',
      );
    } catch (error) {
      setOpError(error);
    }
  }

  async function purchase(event: FormEvent) {
    event.preventDefault();
    if (!result || purchaseAction.isPending) return;
    if (locations.length > 1 && !locationId) return;
    await registerStamp(result, token);
  }

  async function redeem(event: FormEvent) {
    event.preventDefault();
    if (!result || !confirm || redeemAction.isPending) return;
    if (locations.length > 1 && !locationId) return;
    setMessage('');
    setOpError(null);
    try {
      const next = await redeemAction.mutateAsync({
        path: '/operator/redemptions',
        body: {
          restaurant_id: restaurantId,
          token,
          confirm: true,
          ...(locationId ? { location_id: locationId } : {}),
        },
      });
      setResult({
        card: next.card,
        phone_masked: result.phone_masked,
        locations: result.locations,
        reward: null,
        allowed_actions: [],
      });
      setStamped(true);
      setToken('');
      setConfirm(false);
      setMessage(
        `Premio canjeado: ${result.reward?.description ?? 'entregado'}`,
      );
    } catch (error) {
      setOpError(error);
    }
  }

  async function resend() {
    const reward = result?.reward;
    if (!reward || resendAction.isPending) return;
    try {
      const sent = await resendAction.mutateAsync({
        path: `/operator/rewards/${reward.id}/resend`,
        body: { restaurant_id: restaurantId },
      });
      setWhatsapp(sent.whatsapp_url);
      setMessage('Preparamos el enlace de WhatsApp. Ábrelo para enviarlo.');
    } catch {}
  }

  const card = result?.card;
  const purchaseAllowed =
    result?.allowed_actions?.includes('purchase') ?? false;
  const redeemOffered = result?.allowed_actions?.includes('redeem') ?? false;
  const redeemAllowed = redeemOffered && resultPurpose === 'reward';
  const error =
    scanError ||
    friendlyError(
      scanAction.error || opError || purchaseAction.error || redeemAction.error,
    ) ||
    resendAction.error;
  const showGuide = desktop && !card && !message && !whatsapp && !error;
  return (
    <div className="ops-shell">
      <PageTitle
        title={
          purpose === 'reward' ? 'Entrega del premio' : 'Una visita, un sello'
        }
        description={
          purpose === 'reward'
            ? 'Revisa el premio y confirma la entrega. El código sirve una sola vez.'
            : 'Escanea el QR del cliente y el sello se suma solo.'
        }
      />
      <div className="ops-main">
        <div className="button-row ops-stage">
          <span className="ops-stage-frame" aria-hidden="true">
            <ScanLine size={44} strokeWidth={1.5} />
          </span>
          <p className="ops-stage-hint">
            Apunta la cámara al QR de la tarjeta o del premio.
          </p>
          <Button
            onClick={() => setCameraOpen(true)}
            disabled={cameraOpen || scanAction.isPending}
          >
            <Camera size={18} />{' '}
            {stamped ? 'Escanear otro cliente' : 'Escanear QR del cliente'}
          </Button>
        </div>
        {cameraOpen && (
          <QrCamera
            onClose={() => setCameraOpen(false)}
            onManual={() => {
              if (manual.current) manual.current.open = true;
              document
                .querySelector<HTMLInputElement>('[data-manual-code]')
                ?.focus();
            }}
            onRead={(value) => {
              setCameraOpen(false);
              void lookupValue(value);
            }}
          />
        )}
      </div>
      {/* En PC el código a mano va en la columna derecha, bajo el resultado,
          y abierto; en el móvil queda plegado bajo el escáner. */}
      <details className="token-details ops-manual" ref={manual}>
        <summary>¿No funciona la cámara? Escribe el código</summary>
        <form
          className="scan-form panel"
          onSubmit={(event) => {
            event.preventDefault();
            void lookupValue(token);
          }}
        >
          <div className="scan-symbol">
            <ScanLine size={27} />
          </div>
          <Field label="Código o enlace del QR">
            {(id) => (
              <Input
                id={id}
                value={token}
                onChange={(event) => {
                  setToken(event.target.value);
                  const inferred = inferScanPurpose(
                    event.target.value,
                    window.location.origin,
                  );
                  if (inferred) setPurpose(inferred);
                }}
                placeholder="Código del QR"
                data-manual-code
                inputMode="text"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={scanAction.isPending}
                required
                maxLength={2048}
              />
            )}
          </Field>
          <Field label="Tipo de código">
            {(id) => (
              <select
                id={id}
                className="input"
                value={purpose}
                onChange={(event) =>
                  setPurpose(event.target.value as ScanPurpose)
                }
              >
                <option value="card">Tarjeta</option>
                <option value="reward">Premio</option>
              </select>
            )}
          </Field>
          <Button disabled={scanAction.isPending} type="submit">
            <QrCode size={18} />
            {scanAction.isPending ? 'Buscando…' : 'Usar código'}
          </Button>
          <p className="field-hint scan-form-hint">
            Usa tu lector o pega el código que el cliente ve en «Mostrar código
            para copiar», bajo el QR de su tarjeta.
          </p>
        </form>
      </details>
      <div className="ops-result">
        <ErrorNotice error={error} />
        {showGuide && (
          <section className="ops-guide" aria-labelledby="ops-guide-title">
            <h2 id="ops-guide-title">Aquí verás el resultado</h2>
            <ol>
              <li>Escanea el QR del cliente o escribe su código.</li>
              <li>
                Un QR de tarjeta suma el sello; un QR de premio pide confirmar
                la entrega.
              </li>
            </ol>
          </section>
        )}
        {message && (
          <p className="notice notice-success" role="status">
            <Check size={20} />
            {message}
          </p>
        )}
        {whatsapp && (
          <p className="notice stack" role="status">
            <span>
              El mensaje no se envía solo. Abre WhatsApp para enviarlo.
            </span>
            <a href={whatsapp} target="_blank" rel="noreferrer">
              Abrir WhatsApp con el enlace del premio
            </a>
          </p>
        )}
        {card && (
          <div className="operations-layout">
            <section className="stack">
              <LoyaltyCard
                program={{ ...card.program, name: card.program_name }}
                balance={card.cycle?.stamps ?? 0}
                compact
              />
              <div className="section-heading">
                <div>
                  <h2>{card.restaurant_name}</h2>
                  <p className="muted">{result.phone_masked}</p>
                </div>
                <span className="badge">
                  {card.cycle?.stamps ?? 0}/{card.cycle?.target ?? card.target}{' '}
                  sellos
                </span>
              </div>
            </section>
            <section className="stack">
              {purchaseAllowed && (
                <form
                  className="panel stack"
                  onSubmit={(event) => void purchase(event)}
                >
                  <div className="purchase-rule">
                    <span>+1</span>
                    <div>
                      <strong>Un sello por compra</strong>
                      <p>Confirma la sucursal para agregarlo.</p>
                    </div>
                  </div>
                  <LocationPicker
                    locations={locations}
                    value={locationId}
                    onChange={chooseLocation}
                  />
                  <Button
                    className="w-full"
                    disabled={
                      purchaseAction.isPending ||
                      (locations.length > 1 && !locationId)
                    }
                    type="submit"
                  >
                    {purchaseAction.isPending ? 'Agregando…' : 'Agregar sello'}
                  </Button>
                </form>
              )}
              {redeemAllowed && result?.reward && (
                <form
                  className="panel stack"
                  onSubmit={(event) => void redeem(event)}
                >
                  <div className="purchase-rule">
                    <span>
                      <Gift size={20} />
                    </span>
                    <div>
                      <strong>{result.reward.description}</strong>
                      <p>Entrega solo si el cliente muestra el QR de canje.</p>
                    </div>
                  </div>
                  <LocationPicker
                    locations={locations}
                    value={locationId}
                    onChange={chooseLocation}
                  />
                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={confirm}
                      onChange={(event) => setConfirm(event.target.checked)}
                    />
                    <span>Confirmo que entregué el premio al cliente.</span>
                  </label>
                  <Button
                    disabled={
                      !confirm ||
                      redeemAction.isPending ||
                      (locations.length > 1 && !locationId)
                    }
                    type="submit"
                  >
                    {redeemAction.isPending
                      ? 'Entregando…'
                      : 'Confirmar entrega'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={resendAction.isPending}
                    onClick={() => void resend()}
                  >
                    Preparar envío por WhatsApp
                  </Button>
                </form>
              )}
              {!stamped && !purchaseAllowed && !redeemAllowed && (
                <p className="notice" role="status">
                  {redeemOffered
                    ? 'Este cliente tiene un premio por entregar. Escanea el QR del premio.'
                    : 'Esta tarjeta no permite operaciones en su estado actual.'}
                </p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
