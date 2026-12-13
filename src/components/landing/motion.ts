import { type RefObject, useCallback, useEffect, useRef } from 'react';

/** Preferencias de movimiento. Seguras en el servidor y en jsdom (sin matchMedia). */
export function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}
export function hasFinePointer() {
  return (
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches
  );
}

/**
 * Inclinación 3D que sigue al cursor. Escribe variables CSS en el elemento
 * (--rx, --ry en grados y --mx, --my en 0…1) una vez por cuadro, sin estado de React.
 */
export function useTilt<T extends HTMLElement>(max = 10) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || prefersReducedMotion() || !hasFinePointer()) return;
    let frame = 0;
    let point: { x: number; y: number } | null = null;
    const paint = () => {
      frame = 0;
      if (!point) {
        node.style.setProperty('--rx', '0deg');
        node.style.setProperty('--ry', '0deg');
        node.style.setProperty('--mx', '0.5');
        node.style.setProperty('--my', '0.5');
        node.removeAttribute('data-tilting');
        return;
      }
      const box = node.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (point.x - box.left) / box.width));
      const y = Math.min(1, Math.max(0, (point.y - box.top) / box.height));
      node.style.setProperty('--rx', `${((0.5 - y) * 2 * max).toFixed(2)}deg`);
      node.style.setProperty('--ry', `${((x - 0.5) * 2 * max).toFixed(2)}deg`);
      node.style.setProperty('--mx', x.toFixed(3));
      node.style.setProperty('--my', y.toFixed(3));
      node.setAttribute('data-tilting', '');
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const move = (event: PointerEvent) => {
      point = { x: event.clientX, y: event.clientY };
      queue();
    };
    const leave = () => {
      point = null;
      queue();
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerleave', leave);
    };
  }, [max]);
  return ref;
}

/**
 * Entradas al hacer scroll: marca con `.is-in` (una sola vez) cada elemento
 * `[data-reveal]` dentro del contenedor cuando entra en pantalla.
 */
export function useReveal<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = Array.from(
      root.querySelectorAll<HTMLElement>('[data-reveal]'),
    );
    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
      for (const item of items) item.classList.add('is-in');
      return;
    }
    root.classList.add('lp-reveal-ready');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add('is-in');
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.15 },
    );
    for (const item of items) observer.observe(item);
    return () => observer.disconnect();
  }, []);
  return ref;
}

const confettiColors = ['#C8F169', '#4F5BFF', '#8B5CF6', '#FFFFFF', '#FFB547'];
type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  velocity: number;
  angle: number;
  wobble: number;
  wobbleSpeed: number;
  tilt: number;
  size: number;
  color: string;
  square: boolean;
  tick: number;
};

/**
 * Confeti en un canvas fijo y temporal (sin dependencias, ~2 KB). Parámetros
 * equivalentes a canvas-confetti: spread 70, startVelocity 35, gravity 0.9,
 * ticks 180. Como mucho un disparo cada `throttleMs`.
 */
export function useConfetti(throttleMs = 1500) {
  const last = useRef(Number.NEGATIVE_INFINITY);
  const cleanup = useRef<() => void>(() => {});
  useEffect(() => () => cleanup.current(), []);
  return useCallback(
    (origin: Element | null) => {
      if (!origin || prefersReducedMotion()) return false;
      const now = performance.now();
      if (now - last.current < throttleMs) return false;
      last.current = now;
      const box = origin.getBoundingClientRect();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) return false;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      canvas.setAttribute('aria-hidden', 'true');
      canvas.className = 'lp-confetti';
      document.body.append(canvas);
      context.scale(ratio, ratio);
      const ticks = 180;
      const gravity = 0.9;
      const decay = 0.9;
      const count = 80 + Math.floor(Math.random() * 40);
      const originX = box.left + box.width / 2;
      const originY = box.top + box.height / 2;
      const particles: Particle[] = Array.from({ length: count }, () => {
        const angle = -(90 + (Math.random() - 0.5) * 70) * (Math.PI / 180);
        return {
          x: originX,
          y: originY,
          vx: 0,
          vy: 0,
          velocity: 35 * 0.5 + Math.random() * 35 * 0.5,
          angle,
          wobble: Math.random() * 10,
          wobbleSpeed: 0.05 + Math.random() * 0.06,
          tilt: Math.random() * Math.PI,
          size: 6 + Math.random() * 5,
          color:
            confettiColors[Math.floor(Math.random() * confettiColors.length)] ??
            '#C8F169',
          square: Math.random() > 0.5,
          tick: 0,
        };
      });
      let frame = 0;
      const stop = () => {
        cancelAnimationFrame(frame);
        canvas.remove();
      };
      cleanup.current();
      cleanup.current = stop;
      const draw = () => {
        context.clearRect(0, 0, window.innerWidth, window.innerHeight);
        let alive = 0;
        for (const p of particles) {
          if (p.tick >= ticks) continue;
          alive += 1;
          p.x += Math.cos(p.angle) * p.velocity;
          p.y += Math.sin(p.angle) * p.velocity + gravity * 3;
          p.velocity *= decay;
          p.wobble += p.wobbleSpeed;
          p.tilt += 0.1;
          p.tick += 1;
          const x = p.x + Math.cos(p.wobble) * 4;
          context.globalAlpha = 1 - p.tick / ticks;
          context.fillStyle = p.color;
          context.save();
          context.translate(x, p.y);
          context.rotate(p.tilt);
          context.scale(1, Math.abs(Math.cos(p.wobble)) * 0.6 + 0.4);
          context.beginPath();
          if (p.square)
            context.roundRect(-p.size / 2, -p.size / 2, p.size, p.size, 2);
          else context.arc(0, 0, p.size / 2, 0, Math.PI * 2);
          context.fill();
          context.restore();
        }
        if (alive) frame = requestAnimationFrame(draw);
        else stop();
      };
      frame = requestAnimationFrame(draw);
      return true;
    },
    [throttleMs],
  );
}
