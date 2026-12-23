"use client";

import { STATUS_LABEL, type Device } from "@/lib/device-types";
import { fmtDateIt, giorniFuori, giorniRitardo } from "@/lib/noleggi-ui";
import { IconDocumento, IconNoleggio, IconRestituzione, IconSanificato } from "./ReceptionIcons";
import "@/app/styles/noleggi.css";

interface DeviceCardProps {
  device: Device;
  exactWidth?: boolean;
  statusColor: string;
  /**
   * Tutte le finestre (vista rapida, noleggio, verbale) vivono nel
   * chiamante, non qui dentro, per due motivi:
   * - appena l'operazione va a buon fine questa card può sparire
   *   dall'elenco filtrato, portandosi via la finestra ancora aperta;
   * - al passaggio del mouse la card ha un `transform`, e dentro un elemento
   *   trasformato `position: fixed` si riferisce a LUI e non allo schermo:
   *   il verbale si apriva incastrato nella riga, con i pulsanti fuori vista.
   */
  onOpen: () => void;
  onDocument: () => void;
  onRent: () => void;
  onReturn: () => void;
  onSanitize: () => void;
  /** Disabilita le azioni di stato mentre una richiesta è in corso, per
   * evitare doppi click che duplicherebbero l'operazione. */
  busy?: boolean;
}

// Tutta la riga apre la vista rapida: il comando vero è il nome
// dell'ausilio, un pulsante la cui area cliccabile copre l'intera card
// (vedi .nol-open), così funziona anche da tastiera e con i lettori di
// schermo. Le azioni stanno sopra e portano la scritta accanto all'icona:
// al banco non bisogna dover ricordare cosa significa ogni simbolo.
export function DeviceCard({
  device: d,
  exactWidth,
  statusColor,
  onOpen,
  onDocument,
  onRent,
  onReturn,
  onSanitize,
  busy,
}: DeviceCardProps) {
  const giorni = d.stato === "noleggiato" ? giorniFuori(d.dal) : null;
  const ritardo = giorniRitardo(d);

  return (
    <div className="card compact nol-card" id={`device-${d.codice}`}>
      <div className="id-badge">{d.codice}</div>
      <div className="card-body">
        <div className="card-top">
          {d.foto ? (
            // Le foto arrivano come data URI già ottimizzate lato upload: next/image non
            // può applicare il suo loader su questo tipo di sorgente.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="card-photo"
              src={d.foto}
              alt=""
              loading="lazy"
              decoding="async"
            />
          ) : null}
          <button
            type="button"
            className="model nol-open"
            onClick={onOpen}
            aria-label={`Apri la scheda di ${d.codice}, ${d.marca} ${d.modello}`}
          >
            {`${d.marca} ${d.modello}`.trim() || d.codice}
          </button>
          {d.larghezza != null ? (
            <span className="width-tag" style={exactWidth ? { borderColor: statusColor } : undefined}>
              {d.larghezza} cm
            </span>
          ) : null}
          <span className={`pill ${d.stato}`}>{STATUS_LABEL[d.stato]}</span>
        </div>
        <div className="meta">
          <strong className="meta-categoria">{d.categoria}</strong>
          {d.sottocategoria ? ` · ${d.sottocategoria}` : ""}
          {d.stato === "disponibile" && d.sanificazione
            ? ` · sanificato il ${fmtDateIt(d.sanificazione)}`
            : ""}
        </div>
        {d.cliente ? (
          <div className="meta nol-rent-line">
            <b>{d.cliente}</b>
            {d.contratto ? ` · n. ${d.contratto}` : ""}
            {d.dal ? ` · dal ${fmtDateIt(d.dal)}` : ""}
            {giorni != null ? ` (${giorni} ${giorni === 1 ? "giorno" : "giorni"})` : ""}
            {ritardo > 0 ? (
              <span className="nol-overdue">
                rientro previsto il {fmtDateIt(d.alPrevisto)}
              </span>
            ) : null}
          </div>
        ) : null}
        {d.nota ? <div className="note">{d.nota}</div> : null}
      </div>
      <div className="card-actions nol-card-actions">
        {d.stato === "disponibile" ? (
          <button
            className="btn primary nol-action"
            type="button"
            aria-label={`Noleggia ${d.codice}`}
            onClick={onRent}
            disabled={busy}
          >
            <IconNoleggio />
            Noleggia
          </button>
        ) : null}
        {d.stato === "noleggiato" ? (
          <button
            className="btn primary nol-action"
            type="button"
            aria-label={`Segna ${d.codice} come restituito`}
            onClick={onReturn}
            disabled={busy}
          >
            <IconRestituzione />
            Restituito
          </button>
        ) : null}
        {d.stato === "da_pulire" ? (
          <button
            className="btn primary nol-action"
            type="button"
            aria-label={`Segna ${d.codice} come sanificato`}
            onClick={onSanitize}
            disabled={busy}
          >
            <IconSanificato />
            Sanificato
          </button>
        ) : null}
        {d.stato === "da_verificare" ? (
          <button
            className="btn nol-action"
            type="button"
            aria-label={`Verifica ${d.codice}`}
            onClick={onOpen}
          >
            Verifica…
          </button>
        ) : null}
        <button
          className="btn nol-action nol-action-doc"
          type="button"
          title="Contratto di noleggio o restituzione"
          aria-label={`Documenti di ${d.codice}`}
          onClick={onDocument}
        >
          <IconDocumento />
          Documenti
        </button>
      </div>
    </div>
  );
}
