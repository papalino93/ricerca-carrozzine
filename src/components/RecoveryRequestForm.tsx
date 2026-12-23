"use client";

import { useState } from "react";

export function RecoveryRequestForm() {
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function requestRecovery() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/recovery/request", { method: "POST" });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) setSent(true);
      else setError(body.error || "Non è stato possibile inviare l'email. Riprova tra qualche minuto.");
    } catch {
      setError("Connessione assente: controlla la rete e riprova.");
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div className="banner success accesso-sent" role="status">
        <strong>Email inviata.</strong> Aprila e premi il collegamento accanto al tuo username: vale 15 minuti.
        Se non la trovi, guarda anche nello spam.
      </div>
    );
  }

  return (
    <>
      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}
      <button className="btn primary login-submit" type="button" onClick={requestRecovery} disabled={loading}>
        {loading ? "Invio in corso…" : "Invia email di recupero"}
      </button>
    </>
  );
}
