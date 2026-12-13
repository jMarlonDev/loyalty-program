import { ArrowRight, KeyRound, UserPlus } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { AccountSession } from '../components/account-session';
import { Brand, ErrorNotice, Field, Loading } from '../components/common';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

const storageKey = 'loyalty:staff-invitation';

interface Preview {
  restaurant_name: string;
  location_name: string;
  expires_at: string;
}

/** Acepta el token suelto o el enlace completo /join-staff#token=… */
export function extractToken(input: string): string {
  const value = input.trim();
  const hash = value.includes('#') ? value.slice(value.indexOf('#') + 1) : '';
  const fromHash = new URLSearchParams(hash).get('token');
  return (fromHash ?? value).trim();
}

function readStored() {
  try {
    return sessionStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function JoinStaffPage() {
  const auth = useAuth();
  const [token, setToken] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const [accepting, setAccepting] = useState(false);
  const [joined, setJoined] = useState<{
    restaurant_name: string;
    location_name: string;
  } | null>(null);
  // Solo se une sola la cuenta que entra desde este formulario. Con una sesión
  // previa (p. ej. el admin probando su enlace) hay que confirmarlo.
  const [confirmed, setConfirmed] = useState(false);
  const started = useRef(false);
  const accepted = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: solo al montar
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const fromHash = new URLSearchParams(window.location.hash.slice(1)).get(
      'token',
    );
    const value = fromHash ?? readStored();
    if (fromHash) {
      try {
        sessionStorage.setItem(storageKey, fromHash);
      } catch {}
      window.history.replaceState(window.history.state, '', '/join-staff');
    }
    setChecked(true);
    if (value) loadToken(String(value));
  }, []);

  function loadToken(value: string) {
    setToken(value);
    setError(null);
    api<{ data: Preview }>('/staff-invitations/preview', {
      method: 'POST',
      body: { token: value },
    })
      .then((result) => setPreview(result.data))
      .catch((failure) => setError(failure));
  }

  function submitCode(event: FormEvent) {
    event.preventDefault();
    const value = extractToken(manual);
    if (!value) return;
    try {
      sessionStorage.setItem(storageKey, value);
    } catch {}
    loadToken(value);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: el celular se lee una vez al aceptar
  useEffect(() => {
    if (!auth.user || !confirmed || !token || !preview || accepted.current)
      return;
    accepted.current = true;
    setAccepting(true);
    api<{
      data: { restaurant_name: string; location_name: string };
    }>('/staff-invitations/accept', {
      method: 'POST',
      body: {
        token,
        ...(phone.trim() ? { phone: phone.replace(/[\s-]/g, '') } : {}),
      },
    })
      .then((result) => {
        try {
          sessionStorage.removeItem(storageKey);
        } catch {}
        setJoined(result.data);
        window.location.assign('/app');
      })
      .catch((failure) => setError(failure))
      .finally(() => setAccepting(false));
  }, [auth.user, confirmed, token, preview]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (
      mode === 'signup' &&
      phone.trim() &&
      !/^\+[1-9]\d{7,14}$/.test(phone.replace(/[\s-]/g, ''))
    ) {
      setFormError(
        new Error(
          'Escribe el celular con código de país, por ejemplo +50370001111.',
        ),
      );
      return;
    }
    setBusy(true);
    setConfirmed(true);
    try {
      if (mode === 'signup')
        await auth.signup(email.trim(), password, name.trim(), '/app');
      else await auth.login(email.trim(), password);
    } catch (failure) {
      setConfirmed(false);
      setFormError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="public-page join-staff-page">
      <header>
        <Brand />
      </header>
      <main id="main-content" className="join-staff">
        {!checked || auth.loading ? (
          <Loading label="Comprobando la invitación…" />
        ) : !token || error ? (
          <form className="join-card stack" onSubmit={submitCode}>
            <div className="join-card-head">
              <span className="join-card-icon" aria-hidden="true">
                <KeyRound size={22} strokeWidth={1.75} />
              </span>
              <div>
                <h1>Únete con un código</h1>
                <p className="muted">
                  Escanea el QR de tu administrador o pega aquí el código o el
                  enlace de invitación.
                </p>
              </div>
            </div>
            {error && (
              <>
                <ErrorNotice error={error} />
                <p className="field-hint">
                  Pide a tu administrador una invitación nueva.
                </p>
              </>
            )}
            <Field label="Código de invitación">
              {(id) => (
                <Input
                  id={id}
                  value={manual}
                  onChange={(event) => setManual(event.target.value)}
                  required
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                />
              )}
            </Field>
            <Button type="submit">
              Continuar
              <ArrowRight size={17} />
            </Button>
          </form>
        ) : joined ? (
          <p className="join-card notice notice-success" role="status">
            Ya formas parte de {joined.restaurant_name} · Sucursal{' '}
            {joined.location_name}.
          </p>
        ) : !preview ? (
          <Loading label="Comprobando la invitación…" />
        ) : (
          <div className="join-card stack">
            <div className="join-card-head">
              <span className="join-card-icon" aria-hidden="true">
                <UserPlus size={22} strokeWidth={1.75} />
              </span>
              <div>
                <p className="join-eyebrow">Invitación al equipo</p>
                <h1>
                  Te invitan a {preview.restaurant_name} · Sucursal{' '}
                  {preview.location_name}
                </h1>
              </div>
            </div>
            {auth.user ? (
              accepting || confirmed ? (
                <Loading label="Uniéndote al equipo…" />
              ) : (
                <AccountSession>
                  <p className="field-hint">
                    La invitación es para una sola persona. Si eres el
                    administrador, abre el enlace en otro navegador.
                  </p>
                  <Button type="button" onClick={() => setConfirmed(true)}>
                    Unirme con esta cuenta
                    <ArrowRight size={17} />
                  </Button>
                </AccountSession>
              )
            ) : (
              <form
                className="join-form stack"
                onSubmit={(event) => void submit(event)}
              >
                <p className="muted">
                  {mode === 'signup'
                    ? 'Crea tu cuenta para unirte.'
                    : 'Entra con tu cuenta para unirte.'}
                </p>
                {mode === 'signup' && (
                  <fieldset className="join-section">
                    <legend>Tus datos</legend>
                    <div className="form-grid">
                      <Field label="Nombre completo">
                        {(id) => (
                          <Input
                            id={id}
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            required
                            autoComplete="name"
                          />
                        )}
                      </Field>
                      <Field label="Celular (opcional)">
                        {(id) => (
                          <Input
                            id={id}
                            type="tel"
                            inputMode="tel"
                            placeholder="+50370001111"
                            value={phone}
                            onChange={(event) => setPhone(event.target.value)}
                            autoComplete="tel"
                          />
                        )}
                      </Field>
                    </div>
                  </fieldset>
                )}
                <fieldset className="join-section">
                  <legend>Acceso</legend>
                  <div className="form-grid">
                    <Field label="Correo electrónico">
                      {(id) => (
                        <Input
                          id={id}
                          type="email"
                          inputMode="email"
                          autoCapitalize="none"
                          spellCheck={false}
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          required
                          autoComplete="email"
                        />
                      )}
                    </Field>
                    <Field label="Contraseña">
                      {(id) => (
                        <Input
                          id={id}
                          type="password"
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          required
                          minLength={mode === 'signup' ? 8 : undefined}
                          autoComplete={
                            mode === 'signup'
                              ? 'new-password'
                              : 'current-password'
                          }
                        />
                      )}
                    </Field>
                  </div>
                </fieldset>
                <ErrorNotice error={formError} />
                <Button disabled={busy} type="submit" className="full-width">
                  {busy
                    ? 'Un momento…'
                    : mode === 'signup'
                      ? 'Crear cuenta y unirme'
                      : 'Entrar y unirme'}
                  <ArrowRight size={17} />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() =>
                    setMode(mode === 'signup' ? 'login' : 'signup')
                  }
                >
                  {mode === 'signup' ? 'Ya tengo cuenta' : 'Crear una cuenta'}
                </Button>
              </form>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
