"use client";

import { useState } from "react";

interface LogoutButtonProps {
  className?: string;
  onLogout?: () => void;
}

export function LogoutButton({ className = "", onLogout }: LogoutButtonProps) {
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");

  async function logout() {
    setStatus("loading");
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error();
    } catch {
      // La sessione è ancora aperta: andare lo stesso a /login riporterebbe
      // alla home, facendo credere di essere usciti da un PC condiviso.
      setStatus("failed");
      return;
    }
    onLogout?.();
    // Ricarica completa e non router.replace(): svuota anche le pagine tenute
    // in memoria dal browser, con i dati dei clienti.
    window.location.replace("/login");
    setStatus("idle");
  }

  return (
    <button type="button" className={className} onClick={logout} disabled={status === "loading"}>
      <span aria-live="polite">
        {status === "loading" ? "Uscita…" : status === "failed" ? "Non uscito: riprova" : "Esci"}
      </span>
    </button>
  );
}
