import { ArrowLeft, ChevronRight, CreditCard } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import {
  Empty,
  ErrorNotice,
  Field,
  Loading,
  PageTitle,
} from '../components/common';
import { ShareQr } from '../components/loyalty-card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { useAction, useResource } from '../lib/api';
import type { AdminCardDetail, AdminCardRow } from '../lib/types';
import { useDesktop } from '../lib/use-desktop';
import { formatDate, statusLabel } from '../lib/utils';
import { countries } from './enrollment';

export function CardsPanel({ restaurantId }: { restaurantId: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'closed'>('all');
  const desktop = useDesktop();
  const list = useResource<AdminCardRow[]>(
    selected ? null : `/restaurants/${restaurantId}/cards`,
  );
  if (selected)
    return (
      <CardDetail
        key={selected}
        restaurantId={restaurantId}
        cardId={selected}
        onBack={() => setSelected(null)}
        onOpen={setSelected}
      />
    );
  const rows = list.data ?? [];
  const counts = {
    all: rows.length,
    active: rows.filter((row) => row.status === 'active').length,
    closed: rows.filter((row) => row.status === 'closed').length,
  };
  const visible =
    filter === 'all' ? rows : rows.filter((row) => row.status === filter);
  const statusCell = (row: AdminCardRow) => (
    <div className="card-status">
      <div className="badge-group">
        <span className={`badge badge-${row.status}`}>
          {row.status === 'active' ? 'Activa' : 'Cerrada'}
        </span>
        {row.is_reenrollment && <span className="badge">Reinscrita</span>}
      </div>
      {row.purge_at && (
        <span className="card-status-hint">
          Se borra el {formatDate(row.purge_at)}
        </span>
      )}
    </div>
  );
  return (
    <>
      <PageTitle
        title="Tarjetas"
        description="Tus clientes. Si alguien cambia de celular o de número, abre su tarjeta y usa «Renovar tarjeta». Las cerradas se pueden recuperar durante 10 días."
      />
      <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      {list.isLoading && <Loading />}
      {!list.isLoading && !list.error && !rows.length && (
        <Empty title="Aún no hay tarjetas">
          Cuando un cliente se una desde el QR del restaurante aparecerá aquí.
        </Empty>
      )}
      {rows.length > 0 && (
        <fieldset className="segmented cards-filter">
          <legend className="sr-only">Filtrar tarjetas</legend>
          {(
            [
              ['all', 'Todas'],
              ['active', 'Activas'],
              ['closed', 'Cerradas'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={filter === value ? 'selected' : undefined}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}{' '}
              <span className="cards-filter-count">{counts[value]}</span>
            </button>
          ))}
        </fieldset>
      )}
      {rows.length > 0 && !visible.length && (
        <p className="muted">No hay tarjetas en este filtro.</p>
      )}
      {desktop ? (
        visible.length > 0 && (
          <div className="table-scroll cards-table">
            <table className="data-table">
              <caption className="sr-only">Clientes inscritos</caption>
              <thead>
                <tr>
                  <th scope="col">Teléfono</th>
                  <th scope="col">Programa</th>
                  <th scope="col">Sellos</th>
                  <th scope="col">Premios</th>
                  <th scope="col">Inicio</th>
                  <th scope="col">Estado</th>
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.card_id}
                    className={
                      row.status === 'closed' ? 'row-closed' : undefined
                    }
                  >
                    <th scope="row" className="cell-phone">
                      {row.phone_masked}
                    </th>
                    <td className="cell-wrap">{row.program_name}</td>
                    <td className="cell-num">{row.stamps}</td>
                    <td className="cell-num">{row.pending_rewards}</td>
                    <td className="cell-date">
                      {formatDate(row.joined_at)}
                      {row.closed_at && (
                        <span>Cierre {formatDate(row.closed_at)}</span>
                      )}
                    </td>
                    <td>{statusCell(row)}</td>
                    <td className="cell-action">
                      <Button
                        variant="secondary"
                        aria-label={`Ver detalle de ${row.phone_masked}`}
                        onClick={() => setSelected(row.card_id)}
                      >
                        Ver
                        <ChevronRight size={16} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="entity-list cards-list">
          {visible.map((row) => (
            <button
              type="button"
              className={`entity-row card-row${row.status === 'closed' ? ' row-closed' : ''}`}
              key={row.card_id}
              aria-label={`Ver detalle de ${row.phone_masked}`}
              onClick={() => setSelected(row.card_id)}
            >
              <div className="entity-icon">
                <CreditCard size={22} />
              </div>
              <div className="entity-main">
                <h3>{row.phone_masked}</h3>
                <p className="muted">
                  {row.program_name} · {row.stamps} sellos
                  {row.pending_rewards > 0 &&
                    ` · ${row.pending_rewards} premio(s)`}
                </p>
                <p className="muted">
                  Inicio {formatDate(row.joined_at)}
                  {row.closed_at && ` · Cierre ${formatDate(row.closed_at)}`}
                </p>
                {statusCell(row)}
              </div>
              <ChevronRight
                size={20}
                className="card-row-chevron"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function CardDetail({
  restaurantId,
  cardId,
  onBack,
  onOpen,
}: {
  restaurantId: string;
  cardId: string;
  onBack: () => void;
  onOpen: (cardId: string) => void;
}) {
  const detail = useResource<AdminCardDetail>(
    `/restaurants/${restaurantId}/cards/${cardId}`,
  );
  const transfer = useAction<{
    token: string;
    url: string;
    expires_at: string;
    phone_changed: boolean;
  }>();
  const [issued, setIssued] = useState<{
    url: string;
    expires_at: string;
    phone_changed: boolean;
  } | null>(null);
  const [changePhone, setChangePhone] = useState(false);
  const [country, setCountry] = useState('CO');
  const [phone, setPhone] = useState('');
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!issued) return;
    const tick = () =>
      setLeft(
        Math.max(
          0,
          Math.floor((Date.parse(issued.expires_at) - Date.now()) / 1000),
        ),
      );
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [issued]);
  async function generate(event: FormEvent) {
    event.preventDefault();
    try {
      setIssued(
        await transfer.mutateAsync({
          path: `/restaurants/${restaurantId}/cards/${cardId}/transfers`,
          body: changePhone && phone.trim() ? { phone, country } : {},
        }),
      );
    } catch {}
  }
  const data = detail.data;
  const desktop = useDesktop();
  const facts = data && (
    <>
      <p className="muted">
        Inicio {formatDate(data.joined_at)}
        {data.closed_at && ` · Cierre ${formatDate(data.closed_at)}`}
      </p>
      {data.purge_at && (
        <p className="notice">
          El cliente salió del programa. Puedes recuperar su tarjeta (empieza
          desde cero) hasta el {formatDate(data.purge_at)}; después se borra.
        </p>
      )}
      {data.is_reenrollment && (
        <p className="notice">
          Reinscrito ({data.previous_cards_count} anteriores)
        </p>
      )}
    </>
  );
  const purchasesBlock = data && (
    <div className="stack detail-block">
      <h2>Compras</h2>
      {data.purchases.length ? (
        <ul>
          {data.purchases.map((purchase, index) => (
            <li key={purchase.id ?? index}>
              {formatDate(purchase.created_at)}
              {purchase.reference && ` · ${purchase.reference}`}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Sin compras.</p>
      )}
    </div>
  );
  const rewardsBlock = data && (
    <div className="stack detail-block">
      <h2>Premios</h2>
      {data.rewards.length ? (
        <ul className="reward-list">
          {data.rewards.map((reward, index) => (
            <li key={reward.id ?? index}>
              <span className="reward-name">{reward.description}</span>{' '}
              {reward.status && (
                <span className={`badge badge-${reward.status}`}>
                  {statusLabel(reward.status)}
                </span>
              )}{' '}
              <span className="reward-dates">
                {reward.earned_at && (
                  <span>Ganado {formatDate(reward.earned_at)}</span>
                )}
                {reward.earned_at && reward.redeemed_at && ' · '}
                {reward.redeemed_at && (
                  <span>Entregado {formatDate(reward.redeemed_at)}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Sin premios.</p>
      )}
    </div>
  );
  const previous = data && data.previous_cards.length > 0 && (
    <section className="stack">
      <h2>Tarjetas anteriores</h2>
      {data.previous_cards.map((card) => (
        <Button
          key={card.card_id}
          variant="secondary"
          onClick={() => onOpen(card.card_id)}
        >
          {formatDate(card.joined_at)} —{' '}
          {card.closed_at ? formatDate(card.closed_at) : 'activa'} (
          {card.status === 'active' ? 'Activa' : 'Cerrada'})
        </Button>
      ))}
    </section>
  );
  const closed = data?.status === 'closed';
  const transferPanel = data && (
    <section
      className="panel stack"
      aria-label={closed ? 'Recuperar tarjeta' : 'Renovar tarjeta'}
    >
      <h2>{closed ? 'Recuperar tarjeta' : 'Renovar tarjeta'}</h2>
      <p className="muted">
        {closed
          ? 'El cliente recibe en su celular una tarjeta nueva desde cero (0 sellos), con su mismo número o uno nuevo. El QR es de un solo uso y vence en 10 minutos.'
          : 'Para un cliente que cambió de celular o de número. Conserva sus sellos y premios; el celular anterior deja de ver la tarjeta. El QR es de un solo uso y vence en 10 minutos.'}
      </p>
      {issued ? (
        left > 0 ? (
          <>
            <p role="status">
              {issued.phone_changed
                ? closed
                  ? 'La tarjeta nueva quedará con el número nuevo. '
                  : 'Al escanearlo, la tarjeta pasa al número nuevo. '
                : ''}
              Pide al cliente que escanee este QR con su celular. Vence en{' '}
              {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}.
            </p>
            <ShareQr
              value={issued.url}
              title={closed ? 'QR de recuperación' : 'QR de renovación'}
              description="Un solo uso."
            />
          </>
        ) : (
          <p className="notice" role="status">
            El QR venció. Genera uno nuevo.
          </p>
        )
      ) : null}
      <form className="stack" onSubmit={(event) => void generate(event)}>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={changePhone}
            onChange={(event) => setChangePhone(event.target.checked)}
          />{' '}
          El cliente cambió de número
        </label>
        {changePhone && (
          <div className="form-grid">
            <Field label="País">
              {(id) => (
                <select
                  id={id}
                  className="input"
                  value={country}
                  onChange={(event) => setCountry(event.target.value)}
                >
                  {countries.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Número nuevo">
              {(id) => (
                <Input
                  id={id}
                  type="tel"
                  inputMode="tel"
                  placeholder="300 123 4567"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  required
                />
              )}
            </Field>
          </div>
        )}
        <ErrorNotice error={transfer.error} />
        <Button disabled={transfer.isPending} type="submit">
          {transfer.isPending
            ? 'Generando…'
            : issued
              ? 'Generar otro QR'
              : closed
                ? 'Generar QR de recuperación'
                : 'Generar QR de renovación'}
        </Button>
      </form>
    </section>
  );
  return (
    <>
      <Button variant="ghost" onClick={onBack}>
        <ArrowLeft size={17} />
        Tarjetas
      </Button>
      <ErrorNotice error={detail.error} retry={() => void detail.refetch()} />
      {detail.isLoading && <Loading />}
      {data && (
        <div className={desktop ? 'card-detail' : 'stack'}>
          <PageTitle
            title={data.phone ?? data.phone_masked ?? ''}
            description={`${data.program_name} · ${data.status === 'active' ? 'Activa' : 'Cerrada'}`}
          />
          {desktop ? (
            <div className="card-detail-grid">
              <div className="stack card-detail-side">
                {facts}
                {previous}
                {transferPanel}
              </div>
              <div className="stack card-detail-main">
                {rewardsBlock}
                {purchasesBlock}
              </div>
            </div>
          ) : (
            <>
              {facts}
              <section className="stack">
                {purchasesBlock}
                {rewardsBlock}
              </section>
              {previous}
              {transferPanel}
            </>
          )}
        </div>
      )}
    </>
  );
}
