"use client";

import { useState } from "react";
import { todayIso } from "@/lib/dates";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import type { SnapshotStatus, TabBackupInfo } from "@/lib/snapshot";

interface BackupManagerProps {
  initialStatus: SnapshotStatus;
  /** false se su Vercel manca CRON_SECRET: il backup notturno non parte. */
  automaticoAttivo: boolean;
  onEseguito: () => void;
  onToast: (message: string) => void;
}

const GIORNI_CONSERVATI = 60;

function fmtDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function giorniFa(iso: string): number {
  return Math.round((Date.parse(`${todayIso()}T00:00:00Z`) - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
}

function quando(iso: string): string {
  const n = giorniFa(iso);
  return n <= 0 ? "oggi" : n === 1 ? "ieri" : `${n} giorni fa`;
}

/** Il backup gira ogni notte: quello di ieri è ancora normale (prima
 * delle quattro o cinque del mattino), oltre qualcosa si è fermato. */
export const inRitardo = (iso: string | null) => iso === null || giorniFa(iso) > 1;

export function BackupManager({ initialStatus, automaticoAttivo, onEseguito, onToast }: BackupManagerProps) {
  const [status, setStatus] = useState(initialStatus);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastTabs, setLastTabs] = useState<TabBackupInfo[] | null>(null);

  const { primario, secondario } = status;
  const ritardo = inRitardo(primario.ultimo);

  async function handleRunNow() {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/backup/manuale", { method: "POST" });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Backup non riuscito");

      const tabs = (body.tabs ?? []) as TabBackupInfo[];
      setLastTabs(tabs);
      const conta = (giorni: number, ultimo: string | null) =>
        ultimo === body.data ? giorni : Math.min(giorni + 1, GIORNI_CONSERVATI);
      setStatus((s) => ({
        primario: { ultimo: body.data, giorni: conta(s.primario.giorni, s.primario.ultimo) },
        secondario: !s.secondario.configurato
          ? s.secondario
          : body.backupSecondario?.riuscito
            ? { configurato: true, ultimo: body.data, giorni: conta(s.secondario.giorni, s.secondario.ultimo) }
            : { ...s.secondario, errore: body.backupSecondario?.errore ?? "errore sconosciuto" },
      }));
      onEseguito();
      onToast(tabs.some((t) => t.errore) ? "Backup fatto solo in parte" : "Backup completato");
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      setRunning(false);
    }
  }

  const falliti = lastTabs?.filter((t) => t.errore) ?? [];

  return (
    <section className="panel">
      <h2>Copie di sicurezza</h2>
      <p className="hint imp-intro">
        Ogni notte si salvano clienti, commesse, noleggi, fascicolazioni, punti, tariffe e impostazioni, e si conservano
        gli ultimi {GIORNI_CONSERVATI} giorni. Le foto degli ausili restano escluse, per non appesantire la copia.
      </p>

      <div className={`imp-esito ${ritardo ? "male" : "bene"}`} role="status">
        <div>
          <b>
            {primario.ultimo === null
              ? "Non risulta ancora nessun backup"
              : ritardo
                ? `Ultimo backup ${quando(primario.ultimo)}: è in ritardo`
                : `Ultimo backup ${quando(primario.ultimo)}`}
          </b>
          <span>
            {primario.ultimo === null
              ? "Fanne uno adesso con “Esegui backup ora”."
              : ritardo
                ? `L'ultimo è del ${fmtDate(primario.ultimo)}: il salvataggio notturno si è fermato. Fanne uno adesso e avvisa chi segue il gestionale.`
                : `${fmtDate(primario.ultimo)} · ${primario.giorni} ${primario.giorni === 1 ? "giorno conservato" : "giorni conservati"} su ${GIORNI_CONSERVATI}`}
          </span>
        </div>
        <button className="btn primary" type="button" onClick={handleRunNow} disabled={running}>
          {running ? "Backup in corso…" : "Esegui backup ora"}
        </button>
      </div>
      {running ? (
        <p className="hint" role="status">
          Può volerci fino a un minuto: non chiudere la pagina.
        </p>
      ) : null}
      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}

      {!automaticoAttivo ? (
        <div className="internal-note">
          <b>Il backup notturno non è attivo.</b>
          <div>
            Su Vercel manca la variabile <code>CRON_SECRET</code>: finché non viene impostata si salva solo premendo il
            pulsante qui sopra.
          </div>
        </div>
      ) : null}

      {falliti.length > 0 ? (
        <div className="banner error" role="alert">
          <b>Non salvate:</b> {falliti.map((t) => `${t.tab} (${t.errore})`).join("; ")}. Per queste resta la copia
          precedente: riprova fra qualche minuto.
        </div>
      ) : null}
      {lastTabs && lastTabs.length > falliti.length ? (
        <details className="imp-dettagli">
          <summary>
            Cosa è stato salvato ({lastTabs.length - falliti.length}{" "}
            {lastTabs.length - falliti.length === 1 ? "elenco" : "elenchi"})
          </summary>
          <ul>
            {lastTabs
              .filter((t) => !t.errore)
              .map((t) => (
                <li key={t.tab}>
                  <span>{t.tab}</span>
                  <span>{t.righe === 1 ? "1 riga" : `${t.righe} righe`}</span>
                </li>
              ))}
          </ul>
        </details>
      ) : null}

      <h3 className="imp-sottotitolo">Seconda copia, su un foglio separato</h3>
      {secondario.configurato ? (
        secondario.errore ? (
          <div className="banner error">
            La seconda copia non funziona: {secondario.errore}
            {secondario.ultimo ? ` L'ultima riuscita è del ${fmtDate(secondario.ultimo)}.` : ""}
          </div>
        ) : secondario.ultimo ? (
          <p className="hint">
            {inRitardo(secondario.ultimo) ? "In ritardo" : "Attiva"}: ultima copia {quando(secondario.ultimo)} (
            {fmtDate(secondario.ultimo)}), {secondario.giorni}{" "}
            {secondario.giorni === 1 ? "giorno conservato" : "giorni conservati"} su {GIORNI_CONSERVATI}.
          </p>
        ) : (
          <p className="hint">Configurata, ma ancora vuota: si riempirà al prossimo backup.</p>
        )
      ) : (
        <>
          <p className="hint">
            Non attiva. La copia principale sta nello stesso foglio Google dei dati: se quel file venisse eliminato,
            sparirebbe anche lei. Una seconda copia gratuita su un altro foglio protegge da questo caso.
          </p>
          <details className="imp-dettagli">
            <summary>Come attivarla</summary>
            <ol>
              <li>Crea un foglio Google vuoto, meglio se in un altro account o in un&apos;altra cartella.</li>
              <li>
                Condividilo come Editor con l&apos;account di servizio del gestionale (la stessa email con cui è
                condiviso il foglio principale) e con nessun altro: conterrà tutti i dati dei clienti.
              </li>
              <li>
                Copia l&apos;ID del foglio, cioè la parte dell&apos;indirizzo tra <code>/d/</code> e <code>/edit</code>.
              </li>
              <li>
                Su Vercel imposta l&apos;ID nella variabile <code>GOOGLE_SHEETS_BACKUP_SPREADSHEET_ID</code> e ripubblica
                il sito.
              </li>
            </ol>
          </details>
        </>
      )}
    </section>
  );
}
