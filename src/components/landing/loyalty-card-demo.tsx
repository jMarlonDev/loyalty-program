import { Check, Repeat2, Ticket } from 'lucide-react';
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { exampleProgram } from '../loyalty-card';
import { useConfetti, useTilt } from './motion';
import { PillButton } from './pill-button';
import { RewardStamp, Stamp } from './stamp';

const START = 3;
const PARTY_MS = 2500;
const defaultToast = {
  title: 'Una visita más cerca',
  detail: 'Así se ve tu tarjeta digital',
};

/** Tarjeta de ejemplo «Club Vuelta» de la portada: sellos animados y fiesta al llegar al premio. */
export function LoyaltyCardDemo() {
  const program = exampleProgram;
  const goal = program.stamps_required;
  const [balance, setBalance] = useState(START);
  const [party, setParty] = useState(false);
  const [entered, setEntered] = useState(false);
  const art = useTilt<HTMLDivElement>(10);
  const reward = useRef<HTMLButtonElement>(null);
  const confetti = useConfetti(1500);
  // -Infinity: el primer clic siempre celebra, aunque la página acabe de cargar.
  const lastParty = useRef(Number.NEGATIVE_INFINITY);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    // Tras la cascada de entrada, los sellos nuevos se estampan sin retraso.
    const id = window.setTimeout(() => setEntered(true), 1400);
    const pending = timers.current;
    return () => {
      window.clearTimeout(id);
      for (const timer of pending) window.clearTimeout(timer);
    };
  }, []);

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  const celebrate = useCallback(
    (force = false) => {
      const now = performance.now();
      if (!force && now - lastParty.current < 1500) return;
      lastParty.current = now;
      confetti(reward.current);
      setParty(true);
      timers.current.push(window.setTimeout(() => setParty(false), PARTY_MS));
    },
    [confetti],
  );

  const resetting = balance >= goal;
  const simulate = () => {
    if (resetting) return;
    const next = balance + 1;
    setBalance(next);
    if (next >= goal) {
      later(() => celebrate(true), 350);
      later(() => setBalance(START), PARTY_MS + 900);
    }
  };

  const toast = party
    ? { title: '🎉 ¡Premio desbloqueado!', detail: 'Así se celebra cada meta' }
    : defaultToast;

  return (
    <div className="lp-demo">
      <div ref={art} className="lp-hero-art">
        <div className="lp-card-back" aria-hidden="true">
          <Repeat2 size={30} />
          <span>Cada visita cuenta.</span>
        </div>
        <div className={`lp-card-main${party ? ' is-party' : ''}`}>
          <article
            className="loyalty-card lp-demo-card"
            style={{
              backgroundColor: program.background_color,
              color: program.text_color,
            }}
            aria-label={`Tarjeta ${program.name}`}
          >
            <span className="lp-shine" aria-hidden="true" />
            <div className="loyalty-card-heading">
              <div>
                <Ticket size={28} strokeWidth={1.5} aria-hidden="true" />
                <h2>{program.name}</h2>
              </div>
              <span className="card-stamp-label">
                SELLOS
                <strong>
                  <span
                    className="lp-count"
                    style={{ '--n': balance } as CSSProperties}
                    aria-hidden="true"
                  />
                  <span className="sr-only">{balance}</span>
                  <span> / {goal}</span>
                </strong>
              </span>
            </div>
            <div className="lp-progress" aria-hidden="true">
              <span
                style={{ '--p': Math.min(1, balance / goal) } as CSSProperties}
              />
            </div>
            <fieldset
              className={`stamp-grid lp-stamps${entered ? ' is-entered' : ''}`}
            >
              <legend className="sr-only">{`${balance} de ${goal} sellos`}</legend>
              {Array.from({ length: goal }, (_, index) => index + 1).map(
                (slot) =>
                  slot === goal ? (
                    <RewardStamp
                      key="reward"
                      ref={reward}
                      slot={slot}
                      goal={goal}
                      open={party || balance >= goal}
                      onCelebrate={() => celebrate()}
                    />
                  ) : (
                    <Stamp
                      key={`stamp-${slot}`}
                      slot={slot}
                      goal={goal}
                      filled={slot <= balance}
                    />
                  ),
              )}
            </fieldset>
            <div className="card-reward">
              <span>Tu próxima recompensa</span>
              <strong className="lp-reward-text">
                {program.reward_description}
              </strong>
            </div>
            <p className="card-message">{program.card_message}</p>
            <span className="example-label">
              Tarjeta de ejemplo · sin valor comercial
            </span>
          </article>
        </div>
        <div className="lp-toast" role="status">
          <span className="receipt-check">
            <Check size={18} aria-hidden="true" />
          </span>
          <div key={toast.title} className="lp-toast-text">
            <strong>{toast.title}</strong>
            <span>{toast.detail}</span>
          </div>
        </div>
      </div>
      <PillButton
        variant="light"
        size="small"
        className="lp-simulate"
        onClick={simulate}
        disabled={resetting}
      >
        {resetting ? '¡Meta completada!' : 'Simular visita'}
      </PillButton>
    </div>
  );
}
