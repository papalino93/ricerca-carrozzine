"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { STATUS_LABEL, type Device, type DeviceStatus } from "@/lib/device-types";
import { fmtDateIt, giorniFuori, giorniRitardo } from "@/lib/noleggi-ui";
import { fmtEuro } from "@/lib/tariffe-types";
import { useModalA11y } from "./useModalA11y";
import "@/app/styles/noleggi.css";

interface DevicePublicViewModalProps {
  device: Device;
  onClose: () => void;
  /**
   * Usato solo per i dispositivi "da verificare": permette di risolvere
   * il dubbio (disponibile/guasto/da pulire) e aggiornare la nota anche
   * dalla ricerca, senza dover passare da /admin solo per questo.
   * Per tutti gli altri stati i dati restano di sola lettura.
   */
  onUpdated: (devices: Device[], message: string) => void;
  /** Le stesse azioni della card: chi apre la scheda per controllare la
   * misura non deve richiuderla per poter noleggiare. */
  onRent: () => void;
  onReturn: () => void;
  onSanitize: () => void;
  onDocument: () => void;
  busy?: boolean;
}

const RESOLVE_OPTIONS: { stato: DeviceStatus; label: string }[] = [
  { stato: "disponibile", label: "Segna disponibile" },
  { stato: "guasto", label: "Segna guasto" },
  { stato: "da_pulire", label: "Segna da pulire" },
];

async function inviaJson(url: string, body: unknown): Promise<Device[]> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await readJson(res);
  if (!res.ok) throw new Error(data.error || "Aggiornamento non riuscito");
  return data.devices;
}

export function DevicePublicViewModal({
  device: d,
  onClose,
  onUpdated,
  onRent,
  onReturn,
  onSanitize,
  onDocument,
  busy,
}: DevicePublicViewModalProps) {
  const [nota, setNota] = useState(d.nota ?? "");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const canResolve = d.stato === "da_verificare";
  const notaCambiata = canResolve && nota.trim() !== (d.nota ?? "").trim();
  const giorni = d.stato === "noleggiato" ? giorniFuori(d.dal) : null;
  const ritardo = giorniRitardo(d);

  // Un tocco fuori dalla finestra non deve buttare via una nota appena
  // scritta: in quel caso si chiude solo con i pulsanti.
  function softClose() {
    if (savingRef.current || notaCambiata) return;
    onClose();
  }
  const dialogRef = useModalA11y(softClose);

  async function save(stato: DeviceStatus | null) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      // Il salvataggio riscrive la scheda INTERA: partire dalla copia a
      // schermo, magari vecchia di qualche minuto, poteva cancellare un
      // noleggio registrato nel frattempo da un'altra postazione. Si rilegge
      // la scheda e si procede solo se è ancora da verificare.
      const res = await fetch("/api/dispositivi", { cache: "no-store" });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Aggiornamento non riuscito");
      const attuale = (body.devices as Device[]).find((x) => x.codice === d.codice);
      if (!attuale || attuale.stato !== "da_verificare") {
        onUpdated(body.devices, `${d.codice} è già stato aggiornato da un'altra postazione`);
        onClose();
        return;
      }

      const nuovaNota = notaCambiata ? nota.trim() || null : attuale.nota;
      let devices = body.devices as Device[];
      if (notaCambiata || (stato && stato !== "disponibile")) {
        devices = await inviaJson("/api/dispositivi", {
          ...attuale,
          nota: nuovaNota,
          stato: stato && stato !== "disponibile" ? stato : attuale.stato,
        });
      }
      // "Disponibile" passa dall'evento dedicato: ricontrolla lo stato sul
      // server e lascia traccia della verifica nello storico.
      if (stato === "disponibile") {
        devices = await inviaJson(`/api/dispositivi/${encodeURIComponent(d.codice)}/eventi`, {
          tipo: "verifica",
        });
      }
      onUpdated(
        devices,
        stato ? `${d.codice} segnato come ${STATUS_LABEL[stato].toLowerCase()}` : "Nota salvata"
      );
      if (stato) onClose();
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  // Si apre solo dopo un clic, quindi mai durante il rendering sul server.
  return createPortal(
    <div
      className="modal-overlay device-public-overlay"
      role="presentation"
      onClick={(e) => {
        e.stopPropagation();
        softClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal device-public-modal nol-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="device-public-view-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 id="device-public-view-title">
            {d.codice} — {d.marca} {d.modello}
          </h3>
          <button className="modal-close" onClick={onClose} aria-label="Chiudi" type="button">
            ×
          </button>
        </div>

        {d.foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="nol-view-photo" src={d.foto} alt={`Foto ${d.codice}`} />
        ) : null}

        <div className="detail-status-row">
          <span className={`pill ${d.stato}`}>{STATUS_LABEL[d.stato]}</span>
        </div>

        {d.stato === "noleggiato" ? (
          <div className="nol-rent-box">
            <div className="nol-rent-client">{d.cliente || "Cliente non indicato"}</div>
            {d.telefono ? (
              <a className="btn nol-call" href={`tel:${d.telefono.replace(/[^\d+]/g, "")}`}>
                Chiama {d.telefono}
              </a>
            ) : (
              <div className="nol-muted">Nessun telefono registrato</div>
            )}
            <dl className="view-grid">
              <div>
                <dt>N. noleggio</dt>
                <dd>{d.contratto || "—"}</dd>
              </div>
              <div>
                <dt>Dal</dt>
                <dd>
                  {fmtDateIt(d.dal) || "—"}
                  {giorni != null ? ` (${giorni} ${giorni === 1 ? "giorno" : "giorni"})` : ""}
                </dd>
              </div>
              <div>
                <dt>Rientro previsto</dt>
                <dd>
                  {fmtDateIt(d.alPrevisto) || "—"}
                  {ritardo > 0 ? (
                    <span className="nol-overdue">
                      {ritardo === 1 ? "1 giorno fa" : `${ritardo} giorni fa`}
                    </span>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt>Tariffa</dt>
                <dd>
                  {d.tariffaApplicata != null
                    ? `${fmtEuro(d.tariffaApplicata)} ${d.tariffaUnita === "settimana" ? "alla settimana" : "al giorno"}`
                    : "Non registrata"}
                  {d.costoConsegna != null ? ` + consegna ${fmtEuro(d.costoConsegna)}` : ""}
                </dd>
              </div>
            </dl>
            {d.notaNoleggio ? <p className="nol-rent-note">{d.notaNoleggio}</p> : null}
          </div>
        ) : null}

        <dl className="view-grid">
          <div>
            <dt>Categoria</dt>
            <dd>
              {d.categoria}
              {d.sottocategoria ? ` · ${d.sottocategoria}` : ""}
            </dd>
          </div>
          {d.larghezza != null ? (
            <div>
              <dt>Larghezza seduta</dt>
              <dd>{d.larghezza} cm</dd>
            </div>
          ) : null}
          {d.sanificazione ? (
            <div>
              <dt>Ultima sanificazione</dt>
              <dd>{fmtDateIt(d.sanificazione)}</dd>
            </div>
          ) : null}
          {!canResolve && d.nota ? (
            <div>
              <dt>Nota di magazzino</dt>
              <dd className="nol-prewrap">{d.nota}</dd>
            </div>
          ) : null}
        </dl>

        {error ? (
          <div className="banner error" role="alert" style={{ marginTop: 12 }}>
            {error}
          </div>
        ) : null}

        {canResolve ? (
          <div className="panel verify-panel" style={{ margin: "12px 0 0" }}>
            <h2>Da verificare</h2>
            <p className="hint" style={{ marginBottom: 10 }}>
              Controllato di persona? Risolvi qui, non serve passare dall&apos;amministrazione.
            </p>
            <div className="field">
              <label htmlFor="nol-verify-nota">Nota</label>
              <textarea
                id="nol-verify-nota"
                rows={2}
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                maxLength={2000}
                disabled={saving}
              />
            </div>
            <div className="card-actions" style={{ marginTop: 8, marginBottom: 14 }}>
              <button
                className="btn verify-save"
                type="button"
                disabled={saving || !notaCambiata}
                onClick={() => save(null)}
              >
                Salva solo la nota
              </button>
            </div>
            <div className="card-actions" style={{ marginTop: 0 }}>
              {RESOLVE_OPTIONS.map((o) => (
                <button
                  key={o.stato}
                  className={
                    o.stato === "disponibile"
                      ? "btn primary verify-resolve-primary"
                      : "btn verify-resolve-secondary"
                  }
                  type="button"
                  disabled={saving}
                  onClick={() => save(o.stato)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="card-actions nol-actions">
          <button className="btn ghost" type="button" onClick={onClose}>
            Chiudi
          </button>
          <button className="btn" type="button" onClick={onDocument}>
            Documenti
          </button>
          {d.stato === "disponibile" ? (
            <button className="btn primary" type="button" onClick={onRent} disabled={busy}>
              Noleggia
            </button>
          ) : null}
          {d.stato === "noleggiato" ? (
            <button className="btn primary" type="button" onClick={onReturn} disabled={busy}>
              Segna restituito
            </button>
          ) : null}
          {d.stato === "da_pulire" ? (
            <button className="btn primary" type="button" onClick={onSanitize} disabled={busy}>
              Segna sanificato
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
