"use client";

import { useRef, useState } from "react";
import { PasswordInput } from "./PasswordInput";
import "@/app/styles/accesso.css";

interface RecoveryPasswordFormProps {
  token: string;
  username: string;
}

export function RecoveryPasswordForm({ token, username }: RecoveryPasswordFormProps) {
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    if (password !== String(data.get("confirm") ?? "")) {
      setError("Le due password non coincidono");
      confirmRef.current?.focus();
      confirmRef.current?.select();
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const response = await fetch("/api/auth/recovery/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string; expired?: boolean };
      if (response.ok) {
        setDone(true);
        return;
      }
      setError(body.error || "Non è stato possibile aggiornare la password. Riprova.");
      setExpired(Boolean(body.expired));
    } catch {
      setError("Connessione assente: la password non è stata cambiata. Controlla la rete e riprova.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <>
        <div className="banner success" role="status">
          Password aggiornata per <strong>{username}</strong>. Usala d&apos;ora in poi su tutti i dispositivi.
        </div>
        <a className="btn primary login-submit accesso-button-link" href="/login">
          Vai all&apos;accesso
        </a>
      </>
    );
  }

  return (
    <form className="login-form" method="post" onSubmit={submit}>
      {/* Permette al gestore di password di aggiornare l'account giusto. */}
      <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
      <div className="field">
        <label htmlFor="new-password">Nuova password</label>
        <PasswordInput
          id="new-password"
          name="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={200}
          aria-describedby="new-password-hint"
          required
          autoFocus
        />
        <p id="new-password-hint" className="hint">
          Almeno 8 caratteri. Meglio una frase facile da ricordare, non usata altrove.
        </p>
      </div>
      <div className="field">
        <label htmlFor="confirm-password">Ripeti la password</label>
        <PasswordInput
          ref={confirmRef}
          id="confirm-password"
          name="confirm"
          autoComplete="new-password"
          minLength={8}
          maxLength={200}
          aria-describedby={error ? "recovery-error" : undefined}
          required
        />
      </div>
      {error ? (
        <div id="recovery-error" className="banner error" role="alert">
          {error}
          {expired ? (
            <>
              {" "}
              <a href="/recupero-accesso">Richiedi un nuovo collegamento</a>
            </>
          ) : null}
        </div>
      ) : null}
      <button className="btn primary login-submit" type="submit" disabled={loading}>
        {loading ? "Salvataggio…" : "Salva nuova password"}
      </button>
    </form>
  );
}
