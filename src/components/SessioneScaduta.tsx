"use client";

import { useEffect, useRef, useState } from "react";
import { SESSIONE_SCADUTA_EVENT } from "@/lib/fetch-json";
import "@/app/styles/schermate.css";

type Stato = "nascosto" | "scaduta" | "ripristinata";

/** Chi chiude l'avviso non deve ritrovarselo a ogni aggiornamento
 * automatico in sottofondo (uno al minuto). */
const SILENZIO_MS = 5 * 60_000;

/**
 * Avviso di sessione scaduta che non fa perdere quello che si stava
 * scrivendo: si rientra da un'altra scheda e questa resta com'è. Tornando
 * qui l'accesso viene ricontrollato da solo.
 *
 * Va montato una volta sola nel layout principale: lo attiva readJson
 * (fetch-json.ts) da qualunque pagina.
 */
export function SessioneScaduta() {
  const [stato, setStato] = useState<Stato>("nascosto");
  const chiusoIl = useRef(0);

  useEffect(() => {
    function alScadere() {
      if (Date.now() - chiusoIl.current > SILENZIO_MS) setStato("scaduta");
    }
    window.addEventListener(SESSIONE_SCADUTA_EVENT, alScadere);
    return () => window.removeEventListener(SESSIONE_SCADUTA_EVENT, alScadere);
  }, []);

  useEffect(() => {
    if (stato === "nascosto") return;
    if (stato === "ripristinata") {
      const timer = setTimeout(() => setStato("nascosto"), 6000);
      return () => clearTimeout(timer);
    }

    let annullato = false;
    async function ricontrolla() {
      if (document.visibilityState !== "visible") return;
      try {
        // Risposta minuscola e senza letture dal foglio Google: basta a
        // sapere se l'accesso è di nuovo valido.
        const res = await fetch("/api/drive-status", { cache: "no-store" });
        if (res.ok && !annullato) setStato("ripristinata");
      } catch {
        // Senza rete non si può dire: ci si riprova al prossimo ritorno.
      }
    }
    document.addEventListener("visibilitychange", ricontrolla);
    window.addEventListener("focus", ricontrolla);
    return () => {
      annullato = true;
      document.removeEventListener("visibilitychange", ricontrolla);
      window.removeEventListener("focus", ricontrolla);
    };
  }, [stato]);

  if (stato === "nascosto") return null;

  if (stato === "ripristinata") {
    return (
      <div className="sessione-scaduta ok" role="status">
        <div>
          <strong>Accesso ripristinato</strong>
          <p>Ora puoi salvare: ripeti l&apos;ultima operazione.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="sessione-scaduta" role="alert">
      <div>
        <strong>La sessione è scaduta</strong>
        <p>Non chiudere questa pagina: quello che hai scritto è ancora qui. Accedi nell&apos;altra scheda e poi torna.</p>
      </div>
      <div className="sessione-scaduta-azioni">
        <a className="btn primary" href="/login" target="_blank" rel="noopener">
          Accedi di nuovo ↗
        </a>
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            chiusoIl.current = Date.now();
            setStato("nascosto");
          }}
        >
          Chiudi
        </button>
      </div>
    </div>
  );
}
