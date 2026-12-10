import { Gift, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Empty, ErrorNotice, Loading } from '../components/common';
import { ShareQr } from '../components/loyalty-card';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { useCustomerAction } from '../lib/api';
import { cardScanUrl } from '../lib/card-qr';
import type { CardView, RewardView } from '../lib/types';
import { useDesktop } from '../lib/use-desktop';
import { formatDate, statusLabel } from '../lib/utils';

/** Premios disponibles (con QR propio de un solo uso) e historial. */
export function CustomerRewards({
  card,
  origin,
  onChanged,
}: {
  card: CardView;
  origin: string | null | undefined;
  onChanged: () => void;
}) {
  const desktop = useDesktop();
  const reissue = useCustomerAction<{ token: string; expires_at: string }>();
  const [message, setMessage] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [delivered, setDelivered] = useState(false);
  const available = card.rewards.filter((item) => item.status === 'available');
  const history = card.rewards.filter((item) => item.status !== 'available');
  const cycle = card.cycle;
  const missing =
    (cycle?.target ?? card.program.stamps_required) - (cycle?.stamps ?? 0);
  const openReward = available.find((item) => item.id === openId) ?? null;
  const openDelivered = history.some(
    (item) => item.id === openId && item.status === 'redeemed',
  );
  // El premio abierto dejó de estar disponible: casi siempre, recién entregado.
  useEffect(() => {
    if (!openId || openReward) return;
    setOpenId(null);
    setDelivered(openDelivered);
  }, [openId, openReward, openDelivered]);

  async function reissueReward(target: RewardView) {
    try {
      await reissue.mutateAsync({
        path: `/customer/rewards/${target.id}/voucher/reissue`,
      });
      setMessage('Generamos un código nuevo. El anterior ya no sirve.');
      onChanged();
    } catch {}
  }
  function qrOf(item: RewardView) {
    const scan =
      item.voucher?.token && origin
        ? cardScanUrl(origin, {
            token: item.voucher.token,
            restaurantId: card.restaurant_id,
            purpose: 'reward',
          })
        : undefined;
    return scan ? (
      <ShareQr
        value={scan}
        title="QR de tu premio"
        description="Sirve una sola vez: el personal lo escanea y confirma la entrega."
        size={desktop ? 232 : undefined}
      />
    ) : (
      <Loading label="Preparando tu premio…" />
    );
  }
  function actions(item: RewardView) {
    return (
      <div className="button-row">
        {item.whatsapp_url && (
          <Button asChild variant="secondary">
            <a href={item.whatsapp_url} target="_blank" rel="noreferrer">
              Enviar a mi WhatsApp
            </a>
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={reissue.isPending}
          onClick={() => void reissueReward(item)}
        >
          Generar un código nuevo
        </Button>
      </div>
    );
  }

  return (
    <section className="stack customer-rewards">
      <h2>
        {available.length > 0
          ? `Premios disponibles (${available.length})`
          : 'Tu premio'}
      </h2>
      {delivered && (
        <p className="notice notice-success" role="status">
          <ShieldCheck size={18} /> Premio entregado. Lo guardamos en tu
          historial.
        </p>
      )}
      {available.length > 0 ? (
        <>
          {!desktop && (
            <p className="field-hint">
              Cada premio tiene su propio QR y sirve una sola vez. El QR de tu
              tarjeta no sirve para canjear.
            </p>
          )}
          {available.map((item) =>
            desktop ? (
              <div className="entity-row reward-row" key={item.id}>
                <span className="entity-icon">
                  <Gift size={20} />
                </span>
                <div className="entity-main">
                  <h3>{item.description}</h3>
                  <p className="muted">
                    Obtenido el {formatDate(item.earned_at)}
                  </p>
                </div>
                <Button variant="secondary" onClick={() => setOpenId(item.id)}>
                  Ver QR
                </Button>
              </div>
            ) : (
              <div className="stack" key={item.id}>
                <p className="notice notice-success">
                  <Gift size={18} /> {item.description}
                </p>
                <p className="field-hint">
                  Obtenido el {formatDate(item.earned_at)}
                </p>
                {qrOf(item)}
                {actions(item)}
              </div>
            ),
          )}
          <ErrorNotice error={reissue.error} />
          {message && <p role="status">{message}</p>}
        </>
      ) : cycle?.state === 'redeemed' ? (
        <p className="notice notice-success">
          <ShieldCheck size={18} /> Premio entregado. Tu nueva tarjeta ya está
          en marcha.
        </p>
      ) : (
        <Empty title="Lo bueno está por llegar">
          {missing === 1 ? 'Te falta 1 compra' : `Te faltan ${missing} compras`}{' '}
          para tu próximo premio: {card.program.reward_description}.
        </Empty>
      )}
      {desktop && openReward && (
        <Dialog
          open
          onOpenChange={(value) => !value && setOpenId(null)}
          title={openReward.description}
          description="Muéstralo al personal. Sirve una sola vez."
        >
          <div className="stack reward-dialog">
            {qrOf(openReward)}
            {actions(openReward)}
            {message && <p role="status">{message}</p>}
          </div>
        </Dialog>
      )}
      <section className="stack reward-history" aria-labelledby="history-title">
        <h2 id="history-title">Historial</h2>
        {history.length === 0 ? (
          <p className="muted">Aquí verás los premios que ya recibiste.</p>
        ) : (
          <div className="entity-list">
            {history.map((item) => (
              <div className="entity-row" key={item.id}>
                <div className="entity-main">
                  <h3>{item.description}</h3>
                  <p className="muted">
                    Obtenido el {formatDate(item.earned_at)}
                    {item.status === 'redeemed' && item.redeemed_at
                      ? ` · Entregado el ${formatDate(item.redeemed_at)}`
                      : ''}
                  </p>
                </div>
                <span
                  className={`badge ${item.status === 'redeemed' ? 'badge-accepted' : 'badge-revoked'}`}
                >
                  {statusLabel(item.status)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
