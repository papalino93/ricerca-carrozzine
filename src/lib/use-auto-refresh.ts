"use client";
import { useEffect, useRef } from "react";

/** Tornando sulla pagina il browser emette sia "visibilitychange" sia
 * "focus": senza questa pausa minima partivano due letture identiche. */
const PAUSA_MINIMA_MS = 5_000;

/**
 * Richiama `refresh` ogni `intervalMs` millisecondi, e in più ogni volta che
 * la pagina torna visibile o riprende il focus (cambio scheda e ritorno,
 * schermo del telefono che si riaccende) o torna la connessione.
 *
 * Senza questo, chi tiene la pagina aperta continua a vedere il magazzino
 * di ore prima: è la causa profonda per cui due operatori potevano
 * noleggiare lo stesso ausilio a due clienti diversi, ognuno vedendo sul
 * proprio schermo il pulsante "Noleggia" perché la propria pagina non
 * sapeva ancora dell'operazione dell'altro.
 *
 * A pagina nascosta non si aggiorna: nessuno la sta guardando, e una scheda
 * dimenticata aperta consumerebbe quota (Vercel e Google Sheets) giorno e
 * notte. Quando torna visibile si aggiorna subito, quindi chi la riapre
 * vede comunque i dati di adesso.
 */
export function useAutoRefresh(refresh: () => void | Promise<void>, intervalMs = 60_000): void {
  // In un ref: l'intervallo/i listener non vanno ricreati ogni volta che la
  // funzione di refresh cambia identità tra un render e l'altro. L'aggiornamento
  // del ref avviene in un effect, non durante il render (leggere/scrivere
  // `.current` in fase di render non è supportato da React).
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    let ultimoAvvio = Date.now();
    let inCorso = false;

    async function aggiorna() {
      if (document.visibilityState !== "visible" || navigator.onLine === false) return;
      // Una lettura lenta non va accavallata con la successiva. Dopo un
      // intervallo e mezzo si riparte comunque: una richiesta rimasta appesa
      // non deve fermare gli aggiornamenti per sempre.
      if (inCorso && Date.now() - ultimoAvvio < intervalMs * 1.5) return;
      ultimoAvvio = Date.now();
      inCorso = true;
      try {
        await refreshRef.current();
      } catch {
        // Silenzioso, come già fanno i chiamanti: ci riprova al giro dopo.
      } finally {
        inCorso = false;
      }
    }

    function alRitorno() {
      if (Date.now() - ultimoAvvio >= PAUSA_MINIMA_MS) void aggiorna();
    }

    const id = setInterval(() => void aggiorna(), intervalMs);
    document.addEventListener("visibilitychange", alRitorno);
    window.addEventListener("focus", alRitorno);
    window.addEventListener("online", alRitorno);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", alRitorno);
      window.removeEventListener("focus", alRitorno);
      window.removeEventListener("online", alRitorno);
    };
  }, [intervalMs]);
}
