"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PasswordInput } from "./PasswordInput";
import "@/app/styles/accesso.css";

interface LoginFormProps {
  nextPath: string;
  /** Avviso da mostrare all'apertura (es. sessione chiusa). */
  notice?: string;
}

interface AuthResponse {
  error?: string;
  retryAfter?: number;
  requiresTwoFactor?: boolean;
  expired?: boolean;
  backupCodesLeft?: number;
}

type Step = "credentials" | "2fa" | "backup-used";

async function postJson(url: string, payload: object): Promise<{ ok: boolean; body: AuthResponse }> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, body: { error: "Connessione assente: controlla la rete e riprova." } };
  }
  const body = (await res.json().catch(() => ({}))) as AuthResponse;
  if (!res.ok && !body.error) body.error = "Il server non risponde correttamente: riprova tra qualche istante.";
  return { ok: res.ok, body };
}

function countdownLabel(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function LoginForm({ nextPath, notice }: LoginFormProps) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("credentials");
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0);
  const [code, setCode] = useState("");
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [remember, setRemember] = useState(false);
  const [backupCodesLeft, setBackupCodesLeft] = useState(0);
  const passwordRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  // Conto alla rovescia dopo troppi errori: allo scadere si può riprovare e
  // l'avviso, che parla di un'attesa ormai finita, sparisce.
  const waiting = waitSeconds > 0;
  useEffect(() => {
    if (!waiting) return;
    const end = Date.now() + waitSeconds * 1000;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setWaitSeconds(left);
      if (left === 0) setError(null);
    }, 500);
    return () => window.clearInterval(timer);
    // Solo all'inizio dell'attesa: la scadenza è fissata una volta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  function showFailure(body: AuthResponse) {
    setError(body.error ?? "Accesso non riuscito");
    setWaitSeconds(body.retryAfter ?? 0);
    setSubmitting(false);
  }

  function backToCredentials(message: string | null = null) {
    setStep("credentials");
    setCode("");
    setUseBackupCode(false);
    setRemember(false);
    setError(message);
    setWaitSeconds(0);
    setSubmitting(false);
  }

  async function handleCredentials(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting || waiting) return;
    // Letti dal modulo e non dallo stato: così valgono anche i dati inseriti
    // dal gestore di password prima che la pagina fosse pronta.
    const data = new FormData(e.currentTarget);
    const typedUsername = String(data.get("username") ?? "").trim();
    setError(null);
    setSubmitting(true);
    const { ok, body } = await postJson("/api/auth/login", {
      username: typedUsername,
      password: String(data.get("password") ?? ""),
    });
    if (!ok) {
      showFailure(body);
      passwordRef.current?.focus();
      passwordRef.current?.select();
      return;
    }
    if (body.requiresTwoFactor) {
      setUsername(typedUsername);
      setStep("2fa");
      setSubmitting(false);
      return;
    }
    // Niente router.refresh() dopo: la home è "force-dynamic" e con lo
    // staleTimes di default (0s) di questo Next.js replace() già rifà la
    // richiesta al server da solo — un refresh() qui raddoppiava il giro
    // su Google Sheets a ogni login, invece di evitare dati vecchi in
    // cache (che qui non può esserci).
    router.replace(nextPath);
  }

  async function verifyCode(value: string) {
    if (submitting || waiting) return;
    setError(null);
    setSubmitting(true);
    const { ok, body } = await postJson("/api/auth/verify-2fa", { code: value, remember });
    if (ok) {
      if (body.backupCodesLeft === undefined) {
        router.replace(nextPath);
        return;
      }
      setBackupCodesLeft(body.backupCodesLeft);
      setStep("backup-used");
      return;
    }
    if (body.expired) {
      backToCredentials(body.error ?? null);
      return;
    }
    showFailure(body);
    if (!useBackupCode) setCode("");
    codeRef.current?.focus();
  }

  function handleCodeChange(value: string) {
    if (useBackupCode) {
      setCode(value);
      return;
    }
    const digits = value.replace(/\D/g, "");
    // Dieci cifre incollate qui sono un codice di recupero.
    if (digits.length === 10) {
      setUseBackupCode(true);
      setCode(`${digits.slice(0, 5)}-${digits.slice(5)}`);
      return;
    }
    const next = digits.slice(0, 6);
    setCode(next);
    if (next.length === 6 && next !== code) void verifyCode(next);
  }

  const errorBanner = error ? (
    <div id="login-error" className="banner error" role="alert">
      {error}
    </div>
  ) : null;
  const describedByError = error ? "login-error" : undefined;

  if (step === "backup-used") {
    return (
      <>
        <div className="login-heading">
          <p className="eyebrow">Accesso riuscito</p>
          <h1 id="login-title">Hai usato un codice di recupero</h1>
          <p className="sub">
            {backupCodesLeft === 0
              ? "Era l'ultimo: se perdi di nuovo il telefono non potrai entrare da solo."
              : backupCodesLeft === 1
                ? "Quel codice non funziona più. Te ne resta uno solo."
                : `Quel codice non funziona più. Te ne restano ${backupCodesLeft}.`}{" "}
            Puoi crearne di nuovi in Impostazioni, scheda Sicurezza.
          </p>
        </div>
        <button className="btn primary login-submit" type="button" autoFocus onClick={() => router.replace(nextPath)}>
          Continua
        </button>
        <button
          className="btn login-submit accesso-secondary"
          type="button"
          onClick={() => router.replace("/admin/impostazioni")}
        >
          Apri Impostazioni
        </button>
      </>
    );
  }

  if (step === "2fa") {
    return (
      <>
        <div className="login-heading">
          <p className="eyebrow">Verifica in due passaggi</p>
          <h1 id="login-title">{useBackupCode ? "Codice di recupero" : "Inserisci il codice"}</h1>
          <p className="sub" id="login-2fa-help">
            {useBackupCode
              ? "Usa uno dei codici da 10 cifre salvati quando hai attivato la verifica. Ognuno funziona una sola volta."
              : "Apri l'app authenticator sul telefono e scrivi le 6 cifre che mostra per Medical Center."}
          </p>
        </div>
        <form
          className="login-form"
          method="post"
          onSubmit={(e) => {
            e.preventDefault();
            void verifyCode(code);
          }}
        >
          <p className="accesso-account">
            <span>
              Account <strong>{username}</strong>
            </span>
            <button className="login-step-back" type="button" onClick={() => backToCredentials()}>
              Cambia account
            </button>
          </p>
          {/* Prima del codice e non dopo: alla sesta cifra il modulo parte da
              solo, e la scelta non si potrebbe più fare. */}
          <label className="login-remember accesso-remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>
              Non chiedere più il codice su questo dispositivo per 30 giorni
              <small>Solo se è un dispositivo tuo o del negozio.</small>
            </span>
          </label>
          <div className="field">
            <label htmlFor="login-2fa-code">{useBackupCode ? "Codice di recupero" : "Codice a 6 cifre"}</label>
            <input
              key={useBackupCode ? "backup" : "app"}
              ref={codeRef}
              id="login-2fa-code"
              name="code"
              className="login-2fa-input accesso-code"
              inputMode="numeric"
              autoComplete={useBackupCode ? "off" : "one-time-code"}
              placeholder={useBackupCode ? "00000-00000" : "000000"}
              maxLength={useBackupCode ? 14 : undefined}
              aria-describedby={["login-2fa-help", describedByError].filter(Boolean).join(" ")}
              aria-invalid={Boolean(error)}
              spellCheck={false}
              value={code}
              onChange={(e) => handleCodeChange(e.target.value)}
              readOnly={submitting}
              required
              autoFocus
            />
          </div>
          {errorBanner}
          <button className="btn primary login-submit" type="submit" disabled={submitting || waiting}>
            {waiting ? `Riprova tra ${countdownLabel(waitSeconds)}` : submitting ? "Verifica in corso…" : "Verifica codice"}
          </button>
          <button
            className="accesso-link"
            type="button"
            disabled={submitting}
            onClick={() => {
              setUseBackupCode((v) => !v);
              setCode("");
              if (!waiting) setError(null);
            }}
          >
            {useBackupCode ? "Usa il codice dell'app" : "Non hai il telefono? Usa un codice di recupero"}
          </button>
          {useBackupCode ? (
            <p className="hint accesso-note">
              Hai perso anche i codici? Un collega può disattivare la verifica per te da Impostazioni, scheda Utenti.
            </p>
          ) : null}
        </form>
      </>
    );
  }

  return (
    <>
      <div className="login-heading">
        <p className="eyebrow">Area riservata</p>
        <h1 id="login-title">Accedi al gestionale</h1>
        <p className="sub">Inserisci il tuo username e la password.</p>
      </div>
      {/* method="post": se si preme Invio prima che la pagina sia pronta, il
          browser spedisce il modulo da solo. Con il GET predefinito la
          password finirebbe nell'indirizzo e nella cronologia. */}
      <form className="login-form" method="post" onSubmit={handleCredentials}>
        {notice && !error ? (
          <div className="banner accesso-notice" role="status">
            {notice}
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="login-username">Username</label>
          <input
            id="login-username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            defaultValue={username}
            aria-describedby={describedByError}
            required
            autoFocus
          />
        </div>
        <div className="field">
          <label htmlFor="login-password">Password</label>
          <PasswordInput
            ref={passwordRef}
            id="login-password"
            name="password"
            autoComplete="current-password"
            enterKeyHint="go"
            aria-describedby={describedByError}
            required
          />
        </div>
        {errorBanner}
        <button className="btn primary login-submit" type="submit" disabled={submitting || waiting}>
          {waiting ? `Riprova tra ${countdownLabel(waitSeconds)}` : submitting ? "Accesso in corso…" : "Accedi"}
        </button>
        <a className="login-recovery-link" href="/recupero-accesso">
          Hai dimenticato username o password?
        </a>
      </form>
    </>
  );
}
