import { Check, Star } from 'lucide-react';
import { type CSSProperties, forwardRef } from 'react';

type StampProps = {
  /** Posición del sello (1…goal). */
  slot: number;
  goal: number;
  filled: boolean;
};

/** Sello de la tarjeta de ejemplo: enfocable, con tooltip y animación de estampado. */
export function Stamp({ slot, goal, filled }: StampProps) {
  const label = `Sello ${slot} de ${goal}${filled ? ', completado' : ''}`;
  return (
    <button
      type="button"
      className={`lp-stamp ${filled ? 'lp-stamp-filled' : 'lp-stamp-empty'}`}
      style={{ '--i': slot - 1 } as CSSProperties}
      aria-label={label}
      data-tip={`Sello ${slot} de ${goal}`}
    >
      <span className="lp-stamp-face">
        {filled ? (
          <Check size={20} strokeWidth={3} aria-hidden="true" />
        ) : (
          <Star size={17} aria-hidden="true" />
        )}
      </span>
    </button>
  );
}

/** Regalo con la tapa en su propio grupo para que pueda saltar. */
function GiftIcon() {
  return (
    <svg
      className="lp-gift"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g className="lp-gift-body">
        <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
        <path d="M12 12v9" />
      </g>
      <g className="lp-gift-lid">
        <rect x="3" y="8" width="18" height="4" rx="1" />
        <path d="M12 8v4" />
        <path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5" />
      </g>
    </svg>
  );
}

/** Sello del premio: borde cónico que gira; al activarse (hover, clic, Enter o Espacio) abre la fiesta. */
export const RewardStamp = forwardRef<
  HTMLButtonElement,
  { slot: number; goal: number; open: boolean; onCelebrate: () => void }
>(function RewardStamp({ slot, goal, open, onCelebrate }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={`lp-stamp lp-stamp-reward${open ? ' is-open' : ''}`}
      style={{ '--i': slot - 1 } as CSSProperties}
      aria-label={`Sello ${slot} de ${goal}: premio. Actívalo para celebrar`}
      data-tip="¡Tu premio!"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') onCelebrate();
      }}
      onClick={onCelebrate}
    >
      <span className="lp-stamp-face">
        <GiftIcon />
      </span>
    </button>
  );
});
