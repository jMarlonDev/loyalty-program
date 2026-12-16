import { ArrowLeft, ArrowRight, Gift, QrCode, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Brand,
  Empty,
  ErrorNotice,
  Loading,
  PageTitle,
} from '../components/common';
import { LoyaltyCard } from '../components/loyalty-card';
import { Button } from '../components/ui/button';
import {
  useCustomerAction,
  useCustomerResource,
  useCustomerSession,
} from '../lib/api';
import {
  clearCardCache,
  readCardCache,
  saveCardCache,
} from '../lib/card-cache';
import { cardScanUrl, uuidPattern } from '../lib/card-qr';
import { useAppOrigin } from '../lib/public-config';
import { useCardEvents } from '../lib/realtime';
import type { CardView } from '../lib/types';
import { CustomerRewards } from './customer-rewards';

export function CustomerCardsPage() {
  const session = useCustomerSession();
  const [closed, setClosed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    const restore = () => {
      const cardId = new URLSearchParams(window.location.search).get('card');
      setSelected(cardId && uuidPattern.test(cardId) ? cardId : null);
    };
    restore();
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  function selectCard(cardId: string | null) {
    setSelected(cardId);
    window.history.pushState(
      window.history.state,
      '',
      cardId ? `/cards?card=${encodeURIComponent(cardId)}` : '/cards',
    );
  }
  // La sesión del dispositivo ya está ligada a una tarjeta: se abre sin lista.
  const sessionCard = session.data?.card_id ?? null;
  const openCard = selected ?? sessionCard;
  return (
    <div className="customer-page">
      <header className="customer-header">
        <Brand />
        <nav aria-label="Mi cuenta">
          <a href="/app">Personal del restaurante</a>
        </nav>
      </header>
      <main id="main-content" className="workspace-content customer-main">
        <ErrorNotice
          error={session.error}
          retry={() => void session.refetch()}
        />
        {closed ? (
          <Empty
            title="Saliste del programa"
            action={
              <Button asChild>
                <a href="/">
                  Ir al inicio
                  <ArrowRight size={17} />
                </a>
              </Button>
            }
          >
            Cerramos tu tarjeta en este dispositivo. Puedes volver a unirte
            escaneando el QR del restaurante.
          </Empty>
        ) : openCard && session.data !== null ? (
          // Sin esperar a la sesión: tarjeta, QR y sesión se piden a la vez.
          <CustomerCardDetail
            key={openCard}
            cardId={openCard}
            onBack={sessionCard ? undefined : () => selectCard(null)}
            onClosed={() => {
              clearCardCache();
              setClosed(true);
            }}
          />
        ) : session.isLoading ? (
          <Loading label="Buscando tus tarjetas…" />
        ) : !session.data ? (
          <NoCustomerSession />
        ) : (
          <CustomerCardList
            phone={session.data.phone_masked}
            onSelect={selectCard}
          />
        )}
      </main>
    </div>
  );
}

function NoCustomerSession() {
  return (
    <Empty
      title="Tus tarjetas viven en tu teléfono"
      action={
        <Button asChild>
          <a href="/">
            Volver al inicio
            <ArrowRight size={17} />
          </a>
        </Button>
      }
    >
      Escanea el QR del restaurante donde compras para recibir tu tarjeta. No
      necesitas correo ni contraseña.
    </Empty>
  );
}

function CustomerCardList({
  phone,
  onSelect,
}: {
  phone: string;
  onSelect: (cardId: string) => void;
}) {
  const cards = useCustomerResource<CardView[]>('/customer/cards', {
    live: true,
  });
  return (
    <>
      <PageTitle
        title="Mis tarjetas"
        description={`Estás en este dispositivo como ${phone}.`}
      />
      <ErrorNotice error={cards.error} retry={() => void cards.refetch()} />
      {cards.isLoading && <Loading />}
      {!cards.isLoading && !cards.error && !cards.data?.length && (
        <Empty
          title="Aún no tienes tarjetas"
          action={
            <Button asChild variant="secondary">
              <a href="/">Buscar un restaurante</a>
            </Button>
          }
        >
          Escanea el QR del restaurante y escribe tu teléfono para empezar.
        </Empty>
      )}
      <div className="customer-cards">
        {cards.data?.map((card) => (
          <button
            type="button"
            className="card-open-button"
            key={card.id}
            onClick={() => onSelect(card.id)}
          >
            <LoyaltyCard
              program={{ ...card.program, name: card.program_name }}
              balance={card.cycle?.stamps ?? 0}
              compact
            />
            <span className="card-open-footer">
              <span>{card.restaurant_name}</span>
              <span>
                {card.cycle?.stamps ?? 0}/{card.cycle?.target ?? card.target}{' '}
                sellos
                {card.cycle?.state === 'reward_available' && ' · Premio listo'}
              </span>
            </span>
          </button>
        ))}
      </div>
      {cards.isFetching && !cards.isLoading && (
        <p className="field-hint" role="status">
          Actualizando tus sellos…
        </p>
      )}
    </>
  );
}

function CustomerCardDetail({
  cardId,
  onBack,
  onClosed,
}: {
  cardId: string;
  onBack?: () => void;
  onClosed: () => void;
}) {
  const card = useCustomerResource<CardView>(`/customer/cards/${cardId}`, {
    live: true,
  });
  const qr = useCustomerResource<{
    token: string;
    rotates_at?: string;
    expires_at?: string;
  }>(`/customer/cards/${cardId}/qr`);
  const appOrigin = useAppOrigin();
  const closeCard = useCustomerAction<{
    stamps_lost: number;
    rewards_lost: number;
  }>();
  const [leaving, setLeaving] = useState<'idle' | 'warn' | 'sure'>('idle');
  const [cached] = useState(() => readCardCache(cardId));
  useCardEvents(cardId);
  const refetchQr = qr.refetch;
  const rotatesAt = qr.data?.rotates_at;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!rotatesAt) {
      setSecondsLeft(null);
      return;
    }
    const target = Date.parse(rotatesAt);
    if (Number.isNaN(target)) return;
    const tick = () =>
      setSecondsLeft(Math.max(0, Math.ceil((target - Date.now()) / 1000)));
    tick();
    const ticker = setInterval(tick, 1000);
    const timer = setTimeout(
      () => void refetchQr(),
      Math.max(target - Date.now(), 5000),
    );
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() >= target - 2000)
        void refetchQr();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      clearInterval(ticker);
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [rotatesAt, refetchQr]);
  useEffect(() => {
    if (card.data) saveCardCache(card.data);
  }, [card.data]);
  const current = card.data ?? cached ?? undefined;
  const availableRewards =
    current?.rewards.filter((item) => item.status === 'available') ?? [];
  const pendingRewards = availableRewards.length;
  async function leave() {
    try {
      await closeCard.mutateAsync({
        path: `/customer/cards/${cardId}/close`,
        body: { confirm: true },
      });
      onClosed();
    } catch {}
  }
  const cycle = current?.cycle ?? null;
  const scan =
    qr.data?.token && current && appOrigin.origin
      ? cardScanUrl(appOrigin.origin, {
          token: qr.data.token,
          restaurantId: current.restaurant_id,
        })
      : undefined;
  return (
    <>
      {onBack && (
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft size={17} />
          Mis tarjetas
        </Button>
      )}
      <ErrorNotice error={card.error} retry={() => void card.refetch()} />
      {card.isLoading && !current && <Loading />}
      {current && (
        <>
          <PageTitle
            title={current.program_name}
            description="Muestra tu QR en cada compra. Cada visita suma un sello."
          />
          {pendingRewards > 0 && (
            <p className="notice notice-success" role="status">
              <Gift size={18} />
              <span>
                {pendingRewards > 1
                  ? `Tienes ${pendingRewards} premios guardados. Reclámalos cuando quieras; tu tarjeta sigue sumando sellos.`
                  : '¡Ganaste un premio! Está guardado y tu tarjeta empezó de nuevo: puedes seguir sumando sellos.'}
              </span>
            </p>
          )}
          <div className="customer-detail">
            <section className="stack">
              <LoyaltyCard
                program={{ ...current.program, name: current.program_name }}
                balance={cycle?.stamps ?? 0}
                token={scan}
              />
              <p className="field-hint" role="status" aria-live="polite">
                {cycle?.stamps ?? 0} de{' '}
                {cycle?.target ?? current.program.stamps_required} sellos
                {!cycle || cycle.state === 'collecting'
                  ? '. Se actualiza solo al registrar una compra.'
                  : ''}
              </p>
              {secondsLeft !== null && (
                <p className="field-hint" data-testid="qr-countdown">
                  Tu QR se renueva solo en {secondsLeft} s.
                </p>
              )}
              <ErrorNotice error={qr.error} retry={() => void qr.refetch()} />
              {qr.data && (
                <details className="token-details">
                  <summary>
                    <QrCode size={15} /> Mostrar código para copiar
                  </summary>
                  <p className="field-hint">
                    Compártelo solo con personal de este restaurante.
                  </p>
                  <code>{qr.data.token}</code>
                </details>
              )}
              <Button
                variant="secondary"
                disabled={qr.isFetching}
                onClick={() => {
                  void qr.refetch();
                  void card.refetch();
                }}
              >
                <RefreshCw size={16} />
                Actualizar tarjeta
              </Button>
            </section>
            <CustomerRewards
              card={current}
              origin={appOrigin.origin}
              onChanged={() => void card.refetch()}
            />
          </div>
          <section className="panel stack" aria-label="Salir del programa">
            {leaving === 'idle' ? (
              <Button variant="ghost" onClick={() => setLeaving('warn')}>
                Salir del programa
              </Button>
            ) : (
              <>
                <h2>Salir del programa</h2>
                <p className="notice" role="alert">
                  Vas a perder tus {cycle?.stamps ?? 0} sellos.
                  {pendingRewards > 0 &&
                    ` Tienes ${pendingRewards} ${pendingRewards === 1 ? 'premio sin reclamar y lo vas' : 'premios sin reclamar y los vas'} a perder.`}
                </p>
                {leaving === 'warn' ? (
                  <div className="button-row">
                    <Button
                      variant="secondary"
                      onClick={() => setLeaving('sure')}
                    >
                      Continuar
                    </Button>
                    <Button variant="ghost" onClick={() => setLeaving('idle')}>
                      Cancelar
                    </Button>
                  </div>
                ) : (
                  <>
                    <p className="field-hint">
                      Los sellos no se recuperan. Durante 10 días el local puede
                      darte una tarjeta nueva desde cero; después se borra.
                      ¿Seguro que quieres salir?
                    </p>
                    <ErrorNotice error={closeCard.error} />
                    <div className="button-row">
                      <Button
                        disabled={closeCard.isPending}
                        onClick={() => void leave()}
                      >
                        {closeCard.isPending
                          ? 'Saliendo…'
                          : 'Sí, salir del programa'}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={closeCard.isPending}
                        onClick={() => setLeaving('idle')}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}
