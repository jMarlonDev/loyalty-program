import { Check, Gift, Palette, QrCode, Sparkles } from 'lucide-react';
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { prefersReducedMotion, useTilt } from './motion';

type Step = {
  title: string;
  description: string;
  /** Color de la tarjeta y del fondo de la sección cuando está activa. */
  color: string;
  background: string;
  art: ReactNode;
};

const steps: Step[] = [
  {
    title: 'Crea tu programa',
    description: 'Elige la meta, el premio y los colores de tu negocio.',
    color: '#1B2559',
    background: '#141B45',
    art: (
      <div className="lp-art lp-art-program">
        <Palette size={22} aria-hidden="true" />
        <span className="lp-art-swatches">
          <i style={{ background: '#1B2559' }} />
          <i style={{ background: '#4F5BFF' }} />
          <i style={{ background: '#C8F169' }} />
        </span>
        <strong>Meta: 8 sellos</strong>
      </div>
    ),
  },
  {
    title: 'Comparte tu QR',
    description: 'El cliente lo escanea y crea su tarjeta con su teléfono.',
    color: '#4F5BFF',
    background: '#262FA3',
    art: (
      <div className="lp-art lp-art-qr">
        <QrCode size={74} strokeWidth={1.4} aria-hidden="true" />
      </div>
    ),
  },
  {
    title: 'Suma sellos',
    description:
      'Tu equipo escanea en cada compra y el sello llega al instante.',
    color: '#8B5CF6',
    background: '#4A2399',
    art: (
      <div className="lp-art lp-art-stamps">
        {[0, 1, 2, 3, 4].map((slot) => (
          <i key={slot} className={slot < 3 ? 'is-filled' : ''}>
            {slot < 3 && <Check size={14} strokeWidth={3} aria-hidden="true" />}
          </i>
        ))}
      </div>
    ),
  },
  {
    title: 'Entrega el premio',
    description: 'Al completar la meta, el premio queda listo para canjear.',
    color: '#C8F169',
    background: '#2C3A0E',
    art: (
      <div className="lp-art lp-art-gift">
        <Gift size={46} strokeWidth={1.6} aria-hidden="true" />
        <Sparkles className="lp-art-spark" size={20} aria-hidden="true" />
      </div>
    ),
  },
];

const PIN_QUERY =
  '(min-width: 768px) and (prefers-reduced-motion: no-preference)';
const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * «¿Cómo funciona?»: en escritorio la sección se fija y el scroll vertical
 * desplaza las tarjetas en horizontal (con imán a la más cercana por resorte);
 * en móvil es un carrusel con scroll-snap. Todo se pinta por refs en cada
 * cuadro: React solo se entera cuando cambia la tarjeta activa.
 */
const count = steps.length;

export function HowItWorksCarousel() {
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLElement>(null);
  const cards = useRef<(HTMLElement | null)[]>([]);
  const stage = useTilt<HTMLDivElement>(8);
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    const query = window.matchMedia?.(PIN_QUERY);
    if (!query) return;
    const update = () => setPinned(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const root = section.current;
    const row = track.current;
    if (!root || !row) return;
    const reduced = prefersReducedMotion();
    let raw = 0;
    let shown = 0;
    let speed = 0;
    let scrolling = false;
    let frame = 0;
    let idle = 0;
    let last = 0;

    const read = () => {
      if (pinned) {
        const box = root.getBoundingClientRect();
        const range = Math.max(1, box.height - window.innerHeight);
        raw = clamp(-box.top / range, 0, 1) * (count - 1);
      } else {
        const first = cards.current[0];
        const second = cards.current[1];
        const step = first && second ? second.offsetLeft - first.offsetLeft : 1;
        raw = clamp(row.scrollLeft / Math.max(1, step), 0, count - 1);
      }
    };

    const paint = () => {
      const spacing = clamp(window.innerWidth * 0.3, 300, 420);
      cards.current.forEach((card, index) => {
        if (!card) return;
        const distance = index - shown;
        const near = clamp(distance, -1, 1);
        const amount = Math.abs(near);
        if (reduced) {
          card.style.opacity = '';
        } else {
          const x = pinned ? distance * spacing : 0;
          card.style.transform = `translate3d(${x.toFixed(1)}px, ${(amount * 40).toFixed(1)}px, 0) rotate(${(near * 12).toFixed(2)}deg) scale(${(1 - amount * 0.12).toFixed(3)})`;
          card.style.opacity = String(
            pinned && Math.abs(distance) > 1.6 ? 0 : 1 - amount * 0.45,
          );
          card.style.filter =
            amount > 0.01 ? `blur(${(amount * 2).toFixed(2)}px)` : '';
        }
        card.style.zIndex = String(100 - Math.round(Math.abs(distance) * 10));
      });
      const index = clamp(Math.round(shown), 0, count - 1);
      if (index !== activeRef.current) {
        activeRef.current = index;
        setActive(index);
      }
    };

    const tick = (now: number) => {
      const elapsed = Math.min(0.032, (now - last) / 1000 || 0.016);
      last = now;
      if (pinned && !reduced) {
        // Mientras hay scroll sigue al dedo; al soltar, resorte hacia la tarjeta más cercana.
        const target = scrolling ? raw : Math.round(raw);
        const force = 180 * (target - shown) - 22 * speed;
        speed += force * elapsed;
        shown += speed * elapsed;
        paint();
        if (
          scrolling ||
          Math.abs(target - shown) > 0.0005 ||
          Math.abs(speed) > 0.001
        ) {
          frame = requestAnimationFrame(tick);
          return;
        }
        shown = target;
        speed = 0;
      } else {
        shown = raw;
      }
      paint();
      frame = 0;
    };
    const kick = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const onScroll = () => {
      read();
      scrolling = true;
      window.clearTimeout(idle);
      idle = window.setTimeout(() => {
        scrolling = false;
        kick();
      }, 140);
      kick();
    };

    read();
    shown = pinned ? Math.round(raw) : raw;
    paint();
    const target: Window | HTMLElement = pinned ? window : row;
    target.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      target.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.clearTimeout(idle);
      cancelAnimationFrame(frame);
      for (const card of cards.current) {
        if (!card) continue;
        card.style.transform = '';
        card.style.opacity = '';
        card.style.filter = '';
      }
    };
  }, [pinned]);

  const goTo = (index: number) => {
    const root = section.current;
    const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
    if (pinned && root) {
      const top = root.getBoundingClientRect().top + window.scrollY;
      const range = root.offsetHeight - window.innerHeight;
      window.scrollTo({ top: top + (range * index) / (count - 1), behavior });
      return;
    }
    const row = track.current;
    const card = cards.current[index];
    if (row && card) {
      row.scrollTo({
        left: card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2,
        behavior,
      });
    }
  };

  const current = steps[active] ?? steps[0];
  return (
    <section
      ref={section}
      id="como-funciona"
      className="lp-how"
      style={{ '--steps': count } as CSSProperties}
      aria-labelledby="como-funciona-title"
    >
      <div
        ref={stage}
        className="lp-how-stage"
        style={{ backgroundColor: current?.background }}
      >
        <div className="lp-blobs" aria-hidden="true">
          <span className="lp-blob lp-blob-a" />
          <span className="lp-blob lp-blob-b" />
          <span className="lp-blob lp-blob-c" />
        </div>
        <div className="lp-how-intro">
          <span className="lp-eyebrow">Paso a paso</span>
          <h2 id="como-funciona-title">¿Cómo funciona?</h2>
        </div>
        <section
          ref={track}
          className="lp-steps-track"
          aria-label="Pasos del programa"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: en móvil es un carrusel con scroll y axe exige recorrerlo con el teclado.
          tabIndex={0}
        >
          {steps.map((step, index) => (
            <article
              key={step.title}
              ref={(node) => {
                cards.current[index] = node;
              }}
              className={`lp-step${index === active ? ' is-active' : ''}${step.color === '#C8F169' ? ' is-light' : ''}`}
              style={{ '--step-color': step.color } as CSSProperties}
              aria-label={`Paso ${index + 1} de ${count}: ${step.title}`}
            >
              <div className="lp-step-float">
                <div className="lp-step-tilt">
                  <div className="lp-step-glass">
                    <span className="lp-step-number">0{index + 1}</span>
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                  <div className="lp-step-art">{step.art}</div>
                </div>
              </div>
            </article>
          ))}
        </section>
        <div className="lp-dots">
          {steps.map((step, index) => (
            <button
              key={step.title}
              type="button"
              className={index === active ? 'is-active' : ''}
              aria-label={`Ir al paso ${index + 1}: ${step.title}`}
              aria-current={index === active ? 'step' : undefined}
              onClick={() => goTo(index)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
