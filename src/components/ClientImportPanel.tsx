"use client";

import { useRef, useState } from "react";
import type { ClientRecord, ImportResult } from "@/lib/clients";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";

const MAX_BYTES = 4 * 1024 * 1024;

interface ClientImportPanelProps {
  onImported: (clients: ClientRecord[]) => void;
  onClose: () => void;
}

/**
 * Import dell'anagrafica da CSV in due passi: scelto il file si vede cosa
 * succederebbe (quanti nuovi, quanti completati, chi viene saltato e perché),
 * e solo dopo si conferma. Un import riscrive centinaia di schede in un colpo
 * e non si annulla.
 */
export function ClientImportPanel({ onImported, onClose }: ClientImportPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sovrascrivi, setSovrascrivi] = useState(false);
  const [anteprima, setAnteprima] = useState<ImportResult | null>(null);
  const [fatto, setFatto] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<"anteprima" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function invia(f: File, opzioni: { sovrascrivi: boolean; anteprima: boolean }) {
    setError(null);
    setFatto(null);
    if (f.size > MAX_BYTES) {
      setAnteprima(null);
      setError("Il file è troppo grande (massimo 4 MB): dividilo in due.");
      return;
    }
    setBusy(opzioni.anteprima ? "anteprima" : "import");
    try {
      const form = new FormData();
      form.append("file", f);
      if (opzioni.anteprima) form.append("anteprima", "1");
      if (opzioni.sovrascrivi) form.append("sovrascrivi", "1");
      const res = await fetch("/api/clienti/import", { method: "POST", body: form });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Import non riuscito");
      if (opzioni.anteprima) {
        setAnteprima(body);
      } else {
        setFatto(body);
        setFile(null);
        setAnteprima(null);
        onImported(body.clients);
      }
    } catch (err) {
      if (opzioni.anteprima) setAnteprima(null);
      setError(networkErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  function scegliModo(valore: boolean) {
    setSovrascrivi(valore);
    if (file) void invia(file, { sovrascrivi: valore, anteprima: true });
  }

  const niente = anteprima != null && anteprima.nuovi === 0 && anteprima.aggiornati === 0;

  return (
    <section className="panel" aria-labelledby="cli-import-titolo">
      <div className="cli-panel-head">
        <h2 id="cli-import-titolo">Importa anagrafica da CSV</h2>
        <button type="button" className="btn ghost" onClick={onClose} disabled={busy === "import"}>
          Chiudi
        </button>
      </div>
      <p className="cli-testo">
        Va bene l&apos;export di fedelta.store o un foglio Excel salvato come CSV. Chi è già in anagrafica viene
        riconosciuto dal nome o dal numero di tessera e completato, non duplicato. Prima di scrivere vedi un
        riepilogo.
      </p>

      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          // Azzerato subito: riscegliere lo stesso file (corretto nel
          // frattempo) deve far ripartire l'anteprima.
          e.target.value = "";
          if (!f) return;
          setFile(f);
          void invia(f, { sovrascrivi, anteprima: true });
        }}
      />
      <div className="card-actions cli-file">
        <button type="button" className="btn" onClick={() => inputRef.current?.click()} disabled={busy != null}>
          {file ? "Cambia file" : "Scegli il file CSV"}
        </button>
        {file ? <span className="cli-testo">{file.name}</span> : null}
        {busy === "anteprima" ? <span className="cli-testo" role="status">Lettura del file…</span> : null}
      </div>

      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}

      {fatto ? (
        <div className="banner success" role="status">
          Import completato: {fatto.nuovi} {fatto.nuovi === 1 ? "cliente nuovo" : "clienti nuovi"}, {fatto.aggiornati}{" "}
          {fatto.aggiornati === 1 ? "scheda aggiornata" : "schede aggiornate"}.
          {fatto.omonimi.length === 1
            ? " 1 omonimo saltato, da inserire a mano."
            : fatto.omonimi.length
              ? ` ${fatto.omonimi.length} omonimi saltati, da inserire a mano.`
              : ""}
        </div>
      ) : null}

      {anteprima ? (
        <>
          <dl className="cli-riepilogo">
            <div>
              <dt>Nuovi clienti</dt>
              <dd>{anteprima.nuovi}</dd>
            </div>
            <div>
              <dt>Schede da aggiornare</dt>
              <dd>{anteprima.aggiornati}</dd>
            </div>
            <div>
              <dt>Già a posto</dt>
              <dd>{anteprima.invariati}</dd>
            </div>
            <div>
              <dt>Righe senza nome</dt>
              <dd>{anteprima.scartati}</dd>
            </div>
          </dl>

          <fieldset className="cli-scelta" disabled={busy != null}>
            <legend>Per chi è già in anagrafica</legend>
            <label className="cli-check">
              <input type="radio" name="modo" checked={!sovrascrivi} onChange={() => scegliModo(false)} />
              <span>
                Aggiungi solo i dati che mancano <span className="cli-tenue">(consigliato)</span>
              </span>
            </label>
            <label className="cli-check">
              <input type="radio" name="modo" checked={sovrascrivi} onChange={() => scegliModo(true)} />
              <span>
                Sostituisci con quelli del file{" "}
                <span className="cli-tenue">(cancella le correzioni fatte qui su telefono, indirizzo, email…)</span>
              </span>
            </label>
          </fieldset>

          {anteprima.omonimi.length > 0 ? (
            <details className="cli-saltati">
              <summary>
                {anteprima.omonimi.length === 1 ? "1 riga saltata" : `${anteprima.omonimi.length} righe saltate`}: stesso
                nome ma persona diversa
              </summary>
              <p className="hint">
                Tessera, codice fiscale o data di nascita non coincidono con la scheda che ha lo stesso nome. Vanno
                aggiunte a mano con «Nuovo cliente».
              </p>
              <ul>
                {anteprima.omonimi.slice(0, 50).map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
              {anteprima.omonimi.length > 50 ? <p className="hint">…e altre {anteprima.omonimi.length - 50}.</p> : null}
            </details>
          ) : null}
          {anteprima.colonneIgnorate.length > 0 ? (
            <p className="hint">Colonne del file non usate: {anteprima.colonneIgnorate.join(", ")}.</p>
          ) : null}

          <div className="card-actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy != null || niente}
              onClick={() => file && void invia(file, { sovrascrivi, anteprima: false })}
            >
              {busy === "import"
                ? "Import in corso…"
                : niente
                  ? "Niente da importare"
                  : `Importa ${anteprima.nuovi + anteprima.aggiornati} ${anteprima.nuovi + anteprima.aggiornati === 1 ? "scheda" : "schede"}`}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
