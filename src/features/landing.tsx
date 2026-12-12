import { Check, Gift, QrCode, Store } from 'lucide-react';
import { type CSSProperties, useEffect, useRef } from 'react';
import { Brand } from '../components/common';
import { HowItWorksCarousel } from '../components/landing/how-it-works-carousel';
import { LoyaltyCardDemo } from '../components/landing/loyalty-card-demo';
import { useReveal } from '../components/landing/motion';
import { PillLink } from '../components/landing/pill-button';

const values = [
  {
    icon: Store,
    title: 'Hazla tuya',
    text: 'Elige la meta, el premio y los colores que hacen único a tu negocio.',
  },
  {
    icon: QrCode,
    title: 'Comparte tu QR',
    text: 'Tus clientes abren el enlace, crean su cuenta y reciben su tarjeta digital.',
  },
  {
    icon: Gift,
    title: 'Da razones para volver',
    text: 'Tu equipo registra cada compra. Al completar la meta, el premio queda disponible.',
  },
];

/** Encabezado translúcido que se compacta al hacer scroll (sin re-render por evento). */
function LandingHeader() {
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const node = header.current;
    if (!node) return;
    let compact = false;
    const update = () => {
      const next = window.scrollY > 8;
      if (next === compact) return;
      compact = next;
      node.classList.toggle('is-compact', next);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return (
    <header ref={header} className="lp-header">
      <Brand />
      <nav aria-label="Navegación principal">
        <PillLink href="/auth" size="small">
          Iniciar sesión
        </PillLink>
      </nav>
    </header>
  );
}

export function LandingPage() {
  const values_ = useReveal<HTMLElement>();
  const client = useReveal<HTMLElement>();
  return (
    <div className="landing lp">
      <LandingHeader />
      <main id="main-content">
        <section className="lp-hero">
          <div className="lp-blobs" aria-hidden="true">
            <span className="lp-blob lp-blob-a" />
            <span className="lp-blob lp-blob-b" />
            <span className="lp-blob lp-blob-c" />
          </div>
          <div className="lp-hero-copy">
            <h1>
              Un buen motivo
              <br />
              para <em>volver.</em>
            </h1>
            <p>
              Tu programa de fidelidad, a tu manera. Crea tarjetas digitales,
              registra compras y recompensa a quienes vuelven a elegirte.
            </p>
            <PillLink href="/auth" magnetic>
              Iniciar sesión
            </PillLink>
            <p className="lp-hero-note">
              <Check size={16} aria-hidden="true" />
              Una compra. Un sello. Un motivo para volver.
            </p>
          </div>
          <LoyaltyCardDemo />
        </section>

        <section
          ref={values_}
          className="lp-values"
          aria-labelledby="valor-title"
        >
          <div className="lp-values-intro">
            <h2 id="valor-title" data-reveal>
              Simple para tu equipo.
              <br />
              Especial para{' '}
              <span className="lp-underline">
                tus clientes.
                <svg
                  viewBox="0 0 220 18"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path d="M3 13 C 50 4, 120 3, 217 10" pathLength={1} />
                </svg>
              </span>
            </h2>
            <p data-reveal style={{ '--i': 1 } as CSSProperties}>
              Desde la primera compra hasta el próximo premio: tarjetas, equipo
              y operaciones en un mismo lugar.
            </p>
          </div>
          <div className="lp-values-grid">
            {values.map(({ icon: Icon, title, text }, index) => (
              <article
                key={title}
                className="lp-value-card"
                data-reveal
                style={{ '--i': index + 2 } as CSSProperties}
              >
                <span className="lp-value-icon">
                  <Icon size={25} aria-hidden="true" />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <HowItWorksCarousel />

        <section ref={client} className="lp-client">
          <div data-reveal>
            <h2>¿Vienes por tus sellos?</h2>
            <p>
              Consulta tus tarjetas y descubre cuánto falta para tu próximo
              premio.
            </p>
          </div>
          <PillLink
            href="/cards"
            data-reveal
            style={{ '--i': 1 } as CSSProperties}
          >
            Ver mis tarjetas
          </PillLink>
        </section>
      </main>
      <footer className="lp-footer">
        <Brand />
        <span>Cada vínculo cuenta.</span>
        <a href="/app">Gestionar mi programa</a>
      </footer>
    </div>
  );
}
