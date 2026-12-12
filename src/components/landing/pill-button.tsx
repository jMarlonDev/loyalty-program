import { type ComponentProps, type ReactNode, useEffect, useRef } from 'react';
import { hasFinePointer, prefersReducedMotion } from './motion';

type Variant = 'primary' | 'light';
type Common = {
  children: ReactNode;
  variant?: Variant;
  size?: 'default' | 'small';
  /** Sigue al cursor hasta 6 px. Solo con puntero fino y sin movimiento reducido. */
  magnetic?: boolean;
  className?: string;
};

function classes({ variant = 'primary', size = 'default', className }: Common) {
  return [
    'lp-pill',
    `lp-pill-${variant}`,
    size === 'small' ? 'lp-pill-small' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

function useMagnet<T extends HTMLElement>(enabled: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node || !enabled || prefersReducedMotion() || !hasFinePointer())
      return;
    let frame = 0;
    const move = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = node.getBoundingClientRect();
        const x = ((event.clientX - box.left) / box.width - 0.5) * 12;
        const y = ((event.clientY - box.top) / box.height - 0.5) * 12;
        node.style.translate = `${Math.max(-6, Math.min(6, x)).toFixed(1)}px ${Math.max(-6, Math.min(6, y)).toFixed(1)}px`;
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      node.style.translate = '';
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerleave', leave);
    };
  }, [enabled]);
  return ref;
}

const Dot = () => <span className="lp-pill-dot" aria-hidden="true" />;

/** Botón en forma de píldora con un punto lima que late; enlace si recibe `href`. */
export function PillLink({
  children,
  variant,
  size,
  magnetic = false,
  className,
  ...props
}: Common & Omit<ComponentProps<'a'>, 'className' | 'children'>) {
  const ref = useMagnet<HTMLAnchorElement>(magnetic);
  return (
    <a
      ref={ref}
      className={classes({ children, variant, size, className })}
      {...props}
    >
      <Dot />
      <span className="lp-pill-label">{children}</span>
    </a>
  );
}

export function PillButton({
  children,
  variant,
  size,
  magnetic = false,
  className,
  type = 'button',
  ...props
}: Common & Omit<ComponentProps<'button'>, 'className' | 'children'>) {
  const ref = useMagnet<HTMLButtonElement>(magnetic);
  return (
    <button
      ref={ref}
      type={type}
      className={classes({ children, variant, size, className })}
      {...props}
    >
      <Dot />
      <span className="lp-pill-label">{children}</span>
    </button>
  );
}
