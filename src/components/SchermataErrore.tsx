"use client";

import { useEffect, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import "@/app/styles/schermate.css";

interface SchermataErroreProps {
  error: unknown;
  /** Rilegge i dati dal server e ridisegna la pagina (prop `retry` di
   * Next.js; `reset` invece ridisegna soltanto, con lo stesso errore). */
  retry: () => void;
  /** Dove portare chi rinuncia: la home del banco o il magazzino. */
  uscita: { href: string; label: string };
}

function ascoltaRete(avvisa: () => void) {
  window.addEventListener("online", avvisa);
  window.addEventListener("offline", avvisa);
  return () => {
    window.removeEventListener("online", avvisa);
    window.removeEventListener("offline", avvisa);
  };
}

/** Pezzi del programma non più disponibili: succede a chi tiene la pagina
 * aperta mentre viene pubblicata una versione nuova. Riprovare non serve,
 * bisogna ricaricare. */
function versioneSuperata(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "ChunkLoadError" ||
    /loading (css )?chunk|failed to load chunk|dynamically imported module|importing a module script/i.test(error.message)
  );
}

export function SchermataErrore({ error, retry, uscita }: SchermataErroreProps) {
  const inRete = useSyncExternalStore(
    ascoltaRete,
    () => navigator.onLine,
    () => true
  );
  const [staRiprovando, avvia] = useTransition();
  const daRicaricare = versioneSuperata(error);
  const codice = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;

  // Tornata la rete si riparte da soli: chi è in magazzino col telefono non
  // deve accorgersene e premere un pulsante.
  useEffect(() => {
    function alRitornoDellaRete() {
      if (!daRicaricare) avvia(retry);
    }
    window.addEventListener("online", alRitornoDellaRete);
    return () => window.removeEventListener("online", alRitornoDellaRete);
  }, [daRicaricare, retry]);

  let titolo = "Questa pagina non si è caricata";
  let testo =
    "Di solito è Google Sheets che non risponde per qualche secondo: aspetta un attimo e riprova. I dati già salvati sono al sicuro.";
  if (!inRete) {
    titolo = "Manca la connessione";
    testo = "Controlla il Wi-Fi o i dati del telefono: appena torna la rete la pagina si ricarica da sola.";
  } else if (daRicaricare) {
    titolo = "C'è una versione nuova";
    testo = "Il gestionale è stato aggiornato mentre questa pagina era aperta. Ricaricala per continuare.";
  }

  return (
    <div className="wrap">
      <div className="panel schermata" role="alert">
        <span className="schermata-icona problema" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 4 2.8 19.5h18.4z" />
            <path d="M12 10v4.5" />
            <path d="M12 17.2v.1" />
          </svg>
        </span>
        <h1>{titolo}</h1>
        <p className="schermata-testo">{testo}</p>
        <div className="schermata-azioni">
          <button
            className="btn primary"
            type="button"
            disabled={staRiprovando}
            onClick={() => (daRicaricare ? window.location.reload() : avvia(retry))}
          >
            {staRiprovando ? "Riprovo…" : daRicaricare ? "Ricarica la pagina" : "Riprova"}
          </button>
          <Link className="btn" href={uscita.href}>
            {uscita.label}
          </Link>
        </div>
        {codice ? <p className="schermata-codice">Codice errore: {codice}</p> : null}
      </div>
    </div>
  );
}
