"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Device } from "@/lib/device-types";
import type { DocumentoTipo } from "@/lib/pdf/VerbaleDocument";
import { calcolaTotale, fmtEuro } from "@/lib/tariffe-types";
import { PrivacyCliente, type StatoPrivacyCliente } from "./PrivacyCliente";
import { SignaturePad } from "./SignaturePad";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { todayIso } from "@/lib/dates";
import { giorniFuori, nomeFileDocumento } from "@/lib/noleggi-ui";
import { useModalA11y } from "./useModalA11y";
import "@/app/styles/noleggi.css";

interface DocumentPanelProps {
  device: Device;
  onClose: () => void;
  /** Forza il tipo iniziale (es. subito dopo un noleggio/restituzione,
   * quando lo stato del dispositivo è già cambiato e non riflette più
   * l'operazione appena fatta). Senza, si deduce dallo stato attuale. */
  forcedTipo?: DocumentoTipo;
  /** Conferma dell'operazione appena conclusa (es. "Noleggio n. 306
   * registrato"): il pannello si apre da solo e deve dire perché. */
  conferma?: string;
}

/** Righe del contratto che il gestionale non registra: compilate qui, finiscono
 * solo sul PDF. */
const CONTRATTO_VUOTO = {
  luogoNascita: "",
  dataNascita: "",
  codiceFiscale: "",
  documento: "",
  cauzione: "",
};

interface VerbaleGenerato {
  /** Il contenuto con cui è stato generato: finché non cambia, stampare e
   * scaricare riusano lo stesso file invece di crearne (e registrarne nel
   * registro, o caricarne su Drive) uno nuovo a ogni clic. */
  chiave: string;
  url: string;
  file: File;
  driveUrl: string | null;
  firmato: boolean;
}

/** "archivia": rifà un verbale firmato che non è arrivato su Drive. */
type Azione = "scarica" | "stampa" | "archivia";

/** Stampa un PDF già pronto senza lasciare la pagina, con una cornice
 * nascosta: niente download da cercare nella cartella e riaprire. */
function stampaPdf(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // Un browser impostato per scaricare i PDF invece di mostrarli non può
    // stamparli da qui: inutile aspettare, si passa subito al ripiego.
    if (navigator.pdfViewerEnabled === false) {
      reject(new Error("lettore PDF assente"));
      return;
    }
    const iframe = document.createElement("iframe");
    iframe.className = "nol-print-frame";
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    const timer = setTimeout(() => {
      iframe.remove();
      reject(new Error("timeout"));
    }, 6000);
    iframe.onload = () => {
      clearTimeout(timer);
      try {
        iframe.contentWindow!.focus();
        iframe.contentWindow!.print();
        // La cornice deve restare finché la finestra di stampa è aperta.
        setTimeout(() => iframe.remove(), 120_000);
        resolve();
      } catch (err) {
        iframe.remove();
        reject(err as Error);
      }
    };
    iframe.src = url;
    document.body.appendChild(iframe);
  });
}

export function DocumentPanel({ device, onClose, forcedTipo, conferma }: DocumentPanelProps) {
  const [tipo, setTipo] = useState<DocumentoTipo>(
    forcedTipo ?? (device.stato === "noleggiato" ? "restituzione" : "consegna")
  );
  const [numeroContratto, setNumeroContratto] = useState(device.contratto ?? "");
  // Una data per ciascun tipo di verbale: la consegna parte dall'inizio del
  // noleggio (anche passato), la restituzione da oggi. Con una data sola,
  // passando da un tipo all'altro cambiava l'etichetta ma non il giorno, e
  // il verbale di consegna usciva con la data di oggi.
  const [date, setDate] = useState<Record<DocumentoTipo, string>>(() => ({
    consegna: device.dal || todayIso(),
    restituzione: todayIso(),
  }));
  const data = date[tipo];
  const [clienteNome, setClienteNome] = useState(device.cliente ?? "");
  const [clienteTelefono, setClienteTelefono] = useState(device.telefono ?? "");
  // null finché non è arrivato dall'anagrafica: se si stampa prima, lo
  // cerca il server.
  const [clienteIndirizzo, setClienteIndirizzo] = useState<string | null>(null);
  const [rientro, setRientro] = useState(device.alPrevisto ?? "");
  const [contratto, setContratto] = useState(CONTRATTO_VUOTO);
  // null finché non si sa (o se il cliente non è in anagrafica).
  const [privacy, setPrivacy] = useState<StatoPrivacyCliente | null>(null);
  const scriviContratto = (campo: keyof typeof CONTRATTO_VUOTO, valore: string) =>
    setContratto((prev) => ({ ...prev, [campo]: valore }));
  // Parte VUOTO di proposito. La nota della scheda è un'annotazione interna
  // di magazzino ("ruota da sostituire", "cliente moroso"): pre-riempirla
  // qui la faceva finire stampata sul verbale che il cliente firma e porta
  // via. La nota resta consultabile qui sotto, ma va copiata a mano.
  const [note, setNote] = useState("");
  // Sezione firma digitale nascosta finché non sappiamo se c'è una cartella
  // Drive dove archiviare il PDF firmato (vedi drive.ts): senza, mostrare i
  // riquadri di firma sarebbe una funzione che sembra esserci ma non salva
  // da nessuna parte oltre al download del momento.
  const [driveConfigured, setDriveConfigured] = useState(false);
  const [firmaCliente, setFirmaCliente] = useState<string | null>(null);
  const [firmaOperatore, setFirmaOperatore] = useState<string | null>(null);
  const [firmaClausole, setFirmaClausole] = useState<string | null>(null);
  const [azione, setAzione] = useState<Azione | null>(null);
  // Oltre allo stato: due clic ravvicinati partono prima che il pulsante
  // risulti disabilitato, e ogni generazione lascia una riga nel registro.
  const inCorsoRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [pdf, setPdf] = useState<VerbaleGenerato | null>(null);
  const pdfUrlRef = useRef<string | null>(null);
  const [askClose, setAskClose] = useState(false);

  // Sui telefoni la stampa da una cornice nascosta non funziona: lì il PDF
  // si scarica, poi si apre o si condivide (anche con la stampante).
  const [touch] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(hover: none) and (pointer: coarse)").matches
  );

  useEffect(() => {
    let vivo = true;
    fetch("/api/drive-status")
      .then((res) => res.json())
      .then((body) => vivo && setDriveConfigured(Boolean(body.configurato)))
      .catch(() => undefined);
    return () => {
      vivo = false;
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!device.cliente) return;
    let vivo = true;
    fetch(`/api/clienti/indirizzo?contratto=1&nome=${encodeURIComponent(device.cliente)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (!vivo || !body) return;
        setClienteIndirizzo((v) => v ?? body.completo);
        setPrivacy(body.privacy ?? null);
        // Quello già scritto a mano nel frattempo resta com'è.
        setContratto((v) => ({
          ...v,
          luogoNascita: v.luogoNascita || body.luogoNascita || "",
          dataNascita: v.dataNascita || body.dataNascita || "",
          codiceFiscale: v.codiceFiscale || body.codiceFiscale || "",
        }));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [device.cliente]);

  const hasTariffa = device.tariffaApplicata != null && device.tariffaUnita != null;
  const firmato = driveConfigured && Boolean(firmaCliente || firmaOperatore || firmaClausole);
  const payload = JSON.stringify({
    tipo,
    numeroContratto: numeroContratto.trim(),
    data,
    note: note.trim(),
    dispositivo: {
      codice: device.codice,
      categoria: device.categoria,
      marca: device.marca,
      modello: device.modello,
      larghezza: device.larghezza,
      dal: device.dal,
    },
    cliente: {
      nome: clienteNome.trim(),
      telefono: clienteTelefono.trim(),
      indirizzo: clienteIndirizzo?.trim() ?? null,
    },
    tariffa: hasTariffa
      ? {
          importo: device.tariffaApplicata,
          unita: device.tariffaUnita,
          costoConsegna: device.costoConsegna ?? null,
          nota: device.notaTariffa ?? null,
        }
      : null,
    firmaCliente: driveConfigured ? firmaCliente : null,
    firmaOperatore: driveConfigured ? firmaOperatore : null,
    ...(tipo === "consegna"
      ? {
          firmaClausole: driveConfigured ? firmaClausole : null,
          contratto: { ...contratto, al: rientro },
          // Il server la rilegge dalla scheda: qui serve solo a rifare il PDF,
          // senza più il foglio in coda, appena la si segna come firmata.
          privacyFirmata: privacy?.privacyFirmata ?? null,
        }
      : {}),
  });
  const pronto = pdf?.chiave === payload ? pdf : null;

  // Le firme appena raccolte non si possono recuperare: un tocco fuori dalla
  // finestra non deve buttarle via senza chiedere.
  const daPerdere = firmato && !pronto;

  function softClose() {
    // Mentre si sta salvando un verbale firmato si aspetta l'esito; per il
    // resto chiudere durante la preparazione non fa danni.
    if (inCorsoRef.current && firmato) return;
    if (daPerdere) setAskClose(true);
    else onClose();
  }
  const dialogRef = useModalA11y(softClose);

  // Dal magazzino questo pannello si apre SOPRA la scheda dell'ausilio, che
  // ascolta anch'essa Esc e Tab: Esc le chiudeva tutte e due, e Tab
  // rimbalzava sempre sul primo comando. Qui i due tasti si gestiscono per
  // primi (fase di cattura) e si fermano.
  const softCloseRef = useRef(softClose);
  useEffect(() => {
    softCloseRef.current = softClose;
  });
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const dialog = dialogRef.current;
      if (!dialog || (e.key !== "Escape" && e.key !== "Tab")) return;
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        softCloseRef.current();
        return;
      }
      const items = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled])"
        )
      );
      if (items.length === 0) return;
      const primo = items[0];
      const ultimo = items[items.length - 1];
      const attivo = document.activeElement;
      if (!dialog.contains(attivo) || (!e.shiftKey && attivo === ultimo)) {
        e.preventDefault();
        primo.focus();
      } else if (e.shiftKey && attivo === primo) {
        e.preventDefault();
        ultimo.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [dialogRef]);

  function cambiaTipo(nuovo: DocumentoTipo) {
    if (nuovo === tipo) return;
    setTipo(nuovo);
    // Una firma vale per il documento che si aveva davanti: quella messa
    // sulla consegna non deve finire sul verbale di restituzione.
    setFirmaCliente(null);
    setFirmaOperatore(null);
    setFirmaClausole(null);
    setAskClose(false);
    setError(null);
  }

  async function genera(daCapo: boolean): Promise<VerbaleGenerato> {
    if (pronto && !daCapo) return pronto;
    const res = await fetch("/api/documento", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
    });
    if (!res.ok) {
      const body = await readJson(res);
      throw new Error(body.error || "Generazione del PDF non riuscita");
    }
    const driveUrl = res.headers.get("X-Drive-Url");
    const file = new File([await res.blob()], nomeFileDocumento(tipo, numeroContratto, device.codice), {
      type: "application/pdf",
    });
    if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
    const url = URL.createObjectURL(file);
    pdfUrlRef.current = url;
    const nuovo = { chiave: payload, url, file, driveUrl, firmato };
    setPdf(nuovo);
    return nuovo;
  }

  function scarica(v: VerbaleGenerato) {
    const a = document.createElement("a");
    a.href = v.url;
    a.download = v.file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function esegui(cosa: Azione) {
    if (inCorsoRef.current) return;
    setAskClose(false);
    if (!data) {
      setError("Indica la data del documento.");
      return;
    }
    if (firmato && !clienteNome.trim()) {
      setError("Scrivi il nome del cliente: il documento è firmato ma non dice da chi.");
      return;
    }
    if (tipo === "consegna" && rientro && rientro < data) {
      setError("Il rientro previsto è prima dell'inizio del noleggio: controlla le date.");
      return;
    }
    if (tipo === "consegna" && firmato && Boolean(firmaCliente) !== Boolean(firmaClausole)) {
      setError("Il cliente deve firmare in tutti e due i riquadri: il contratto e le clausole da approvare a parte.");
      return;
    }
    inCorsoRef.current = true;
    setAzione(cosa);
    setError(null);
    try {
      const v = await genera(cosa === "archivia");
      if (cosa === "scarica") {
        scarica(v);
      } else if (cosa === "stampa") {
        await stampaPdf(v.url).catch(() => {
          throw new Error("La stampa diretta non è partita: apri il PDF qui sotto e stampalo da lì.");
        });
      }
    } catch (err) {
      const msg = networkErrorMessage(err);
      setError(
        msg.startsWith("Connessione assente")
          ? "Connessione assente: il documento non è stato generato. Controlla la rete e riprova."
          : msg
      );
    } finally {
      inCorsoRef.current = false;
      setAzione(null);
    }
  }

  async function condividi(v: VerbaleGenerato) {
    try {
      await navigator.share({ files: [v.file], title: v.file.name });
    } catch {
      // Condivisione annullata dall'operatore: non è un errore.
    }
  }
  const puoCondividere =
    touch &&
    pronto != null &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [pronto.file] });

  const giorni = tipo === "restituzione" ? giorniFuori(device.dal, data) : null;

  // Si apre solo dopo un clic, quindi mai durante il rendering sul server.
  // Fuori dal riquadro che lo apre: dentro una card con `transform` una
  // finestra a posizione fissa resta incastrata nella card stessa.
  return createPortal(
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(e) => {
        e.stopPropagation();
        softClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal nol-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="document-panel-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 id="document-panel-title">{tipo === "consegna" ? "Contratto di noleggio" : "Restituzione"} — {device.codice}</h3>
          <button className="modal-close" onClick={softClose} aria-label="Chiudi" type="button">
            ×
          </button>
        </div>

        {conferma ? (
          <div className="banner success" role="status">
            <b>{conferma}</b> Ora puoi stampare il documento, oppure chiudere e farlo più tardi.
          </div>
        ) : null}

        <div className="nol-summary">
          <span className="nol-code">{device.codice}</span>
          <div>
            <b>
              {device.marca} {device.modello}
            </b>
            <div className="nol-muted">
              {device.categoria}
              {device.larghezza ? ` · seduta ${device.larghezza} cm` : ""}
            </div>
          </div>
        </div>

        {tipo === "consegna" && privacy && device.cliente && clienteNome.trim() === device.cliente ? (
          <PrivacyCliente
            key={privacy.privacyFirmata ?? "manca"}
            nome={device.cliente}
            stato={privacy}
            onChange={setPrivacy}
            avviso={
              firmato
                ? "Con la firma sullo schermo il foglio privacy va stampato a parte. Quando il cliente l'ha firmato, segnalo qui."
                : "Il foglio da firmare esce insieme al contratto. Quando il cliente l'ha firmato, segnalo qui: non verrà più richiesto."
            }
          />
        ) : null}

        <div className="doc-type-tabs">
          {(["consegna", "restituzione"] as const).map((t) => (
            <button
              key={t}
              className={`chip ${tipo === t ? "active" : ""}`}
              onClick={() => cambiaTipo(t)}
              type="button"
              aria-pressed={tipo === t}
              disabled={azione !== null}
            >
              {t === "consegna" ? "Contratto" : "Restituzione"}
            </button>
          ))}
        </div>

        {/* Aperto a mano, non dopo un'operazione: il documento non cambia lo
            stato dell'ausilio, e confondere le due cose lascia noleggi mai
            registrati o mai chiusi. */}
        {!forcedTipo && tipo === "restituzione" && device.stato === "noleggiato" ? (
          <div className="banner nol-warn">
            Il documento da solo non chiude il noleggio: quando l&apos;ausilio rientra va anche segnato
            come restituito.
          </div>
        ) : null}
        {!forcedTipo && tipo === "consegna" && device.stato === "disponibile" ? (
          <div className="banner nol-warn">
            Il contratto stampato da solo non registra il noleggio: l&apos;ausilio resta disponibile finché non
            premi “Noleggia”.
          </div>
        ) : null}

        <div className="field-row">
          <div className="field">
            <label htmlFor="nol-doc-cliente">Cliente</label>
            <input
              id="nol-doc-cliente"
              value={clienteNome}
              onChange={(e) => setClienteNome(e.target.value)}
              placeholder="Nome e cognome"
              autoComplete="off"
            />
          </div>
          <div className="field">
            <label htmlFor="nol-doc-telefono">Telefono</label>
            <input
              id="nol-doc-telefono"
              type="tel"
              value={clienteTelefono}
              onChange={(e) => setClienteTelefono(e.target.value)}
              placeholder="Telefono"
              autoComplete="off"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="nol-doc-indirizzo">Indirizzo</label>
          <input
            id="nol-doc-indirizzo"
            value={clienteIndirizzo ?? ""}
            onChange={(e) => setClienteIndirizzo(e.target.value)}
            placeholder="Via, numero, CAP e città"
            maxLength={300}
            autoComplete="off"
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="nol-doc-data">
              {tipo === "consegna" ? "Data di inizio noleggio" : "Data di restituzione"}
            </label>
            <input
              id="nol-doc-data"
              type="date"
              value={data}
              onChange={(e) => {
                const v = e.target.value;
                setDate((prev) => ({ ...prev, [tipo]: v }));
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="nol-doc-numero">N. contratto</label>
            <input
              id="nol-doc-numero"
              value={numeroContratto}
              onChange={(e) => setNumeroContratto(e.target.value)}
              autoComplete="off"
            />
          </div>
        </div>

        {tipo === "consegna" ? (
          <>
            <div className="field-row">
              <div className="field">
                <label htmlFor="nol-doc-rientro">Rientro previsto</label>
                <input
                  id="nol-doc-rientro"
                  type="date"
                  min={data || undefined}
                  value={rientro}
                  onChange={(e) => setRientro(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="nol-doc-documento">Documento d&apos;identità</label>
                <input
                  id="nol-doc-documento"
                  value={contratto.documento}
                  onChange={(e) => scriviContratto("documento", e.target.value)}
                  placeholder="Tipo e numero"
                  maxLength={80}
                  autoComplete="off"
                />
              </div>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="nol-doc-cauzione">Deposito cauzionale €</label>
                <input
                  id="nol-doc-cauzione"
                  inputMode="decimal"
                  value={contratto.cauzione}
                  onChange={(e) => scriviContratto("cauzione", e.target.value)}
                  maxLength={20}
                  autoComplete="off"
                />
              </div>
              <div className="field">
                <label htmlFor="nol-doc-cf">Codice fiscale</label>
                <input
                  id="nol-doc-cf"
                  value={contratto.codiceFiscale}
                  onChange={(e) => scriviContratto("codiceFiscale", e.target.value.toUpperCase())}
                  maxLength={16}
                  autoComplete="off"
                />
              </div>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="nol-doc-luogo">Nato/a a</label>
                <input
                  id="nol-doc-luogo"
                  value={contratto.luogoNascita}
                  onChange={(e) => scriviContratto("luogoNascita", e.target.value)}
                  maxLength={80}
                  autoComplete="off"
                />
              </div>
              <div className="field">
                <label htmlFor="nol-doc-nascita">Data di nascita</label>
                <input
                  id="nol-doc-nascita"
                  type="date"
                  value={contratto.dataNascita}
                  onChange={(e) => scriviContratto("dataNascita", e.target.value)}
                />
              </div>
            </div>
            <p className="nol-muted nol-gap">
              I campi vuoti restano in bianco sul contratto, da completare a penna. Documento e cauzione
              compaiono solo sul PDF: il gestionale non li conserva.
            </p>
          </>
        ) : null}

        {hasTariffa ? (
          <div className="nol-tariffa-box">
            <div>
              <b>
                {fmtEuro(device.tariffaApplicata!)}{" "}
                {device.tariffaUnita === "settimana" ? "alla settimana" : "al giorno"}
              </b>
              {device.costoConsegna != null ? ` + consegna ${fmtEuro(device.costoConsegna)}` : ""}
              {device.notaTariffa ? ` · ${device.notaTariffa}` : ""}
              <span className="nol-muted"> — stampata sul documento</span>
            </div>
            {giorni != null ? (
              <div className="nol-muted">
                {giorni === 1 ? "1 giorno" : `${giorni} giorni`} di noleggio: circa{" "}
                <b>{fmtEuro(calcolaTotale(device.tariffaApplicata!, device.tariffaUnita!, giorni))}</b>
                {device.costoConsegna ? " più la consegna" : ""}. Promemoria per te, non viene
                stampato.
              </div>
            ) : null}
          </div>
        ) : null}

        {[
          { titolo: "Nota di magazzino", testo: device.nota },
          { titolo: "Nota di questo noleggio", testo: device.notaNoleggio },
        ].map(({ titolo, testo }) =>
          testo ? (
            <div className="internal-note" key={titolo}>
              <b>{titolo}</b> (non viene stampata)
              <div>{testo}</div>
              <button
                type="button"
                className="btn"
                disabled={note.includes(testo)}
                onClick={() => setNote((n) => (n.trim() ? `${n.trimEnd()}\n${testo}` : testo))}
              >
                {note.includes(testo) ? "Copiata nelle note" : "Copia nelle note da stampare"}
              </button>
            </div>
          ) : null
        )}

        <div className="field">
          <label htmlFor="nol-doc-note">Note da stampare</label>
          <textarea
            id="nol-doc-note"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
            placeholder="Facoltative: verranno lette e firmate dal cliente"
          />
        </div>

        {driveConfigured ? (
          <div className="nol-sign-section">
            <h4>Firma sullo schermo (facoltativa)</h4>
            <p className="nol-muted nol-gap">
              Con le firme il documento viene anche salvato su Drive. Senza, si stampa e si firma a
              penna.
            </p>
            {/* key: cambiando tipo di documento i riquadri ripartono puliti. */}
            <SignaturePad key={`c-${tipo}`} label="Firma cliente" onChange={setFirmaCliente} />
            {tipo === "consegna" ? (
              <SignaturePad
                label="Firma cliente per le clausole da approvare a parte"
                onChange={setFirmaClausole}
              />
            ) : null}
            <SignaturePad key={`o-${tipo}`} label="Firma operatore" onChange={setFirmaOperatore} />
          </div>
        ) : null}

        <div className="nol-actions-bar">
          {error ? (
            <div className="banner error" role="alert">
              {error}
            </div>
          ) : null}

          {pronto && !azione ? (
            <div
              className={`banner ${pronto.firmato && !pronto.driveUrl ? "nol-warn" : "success"} nol-done`}
              role="status"
            >
              <span>
                {!pronto.firmato
                  ? "Documento pronto."
                  : pronto.driveUrl
                    ? "Documento firmato salvato su Drive."
                    : "Documento firmato creato, ma NON salvato su Drive: conserva il file scaricato."}
              </span>
              {pronto.driveUrl ? (
                <a href={pronto.driveUrl} target="_blank" rel="noreferrer">
                  Vedi su Drive
                </a>
              ) : null}
              <a href={pronto.url} target="_blank" rel="noreferrer">
                Apri il PDF
              </a>
              {pronto.firmato && !pronto.driveUrl ? (
                <button type="button" className="nol-linkbtn" onClick={() => esegui("archivia")}>
                  Riprova a salvarlo su Drive
                </button>
              ) : null}
              {puoCondividere ? (
                <button type="button" className="nol-linkbtn" onClick={() => condividi(pronto)}>
                  Condividi o stampa
                </button>
              ) : null}
            </div>
          ) : null}

          {askClose ? (
            <>
              <div className="banner nol-warn" role="alert">
                Il documento firmato non è ancora stato salvato. Uscendo perdi le firme.
              </div>
              <div className="card-actions nol-actions">
                <button className="btn danger" type="button" onClick={onClose}>
                  Esci senza salvare
                </button>
                <button
                  className="btn primary"
                  type="button"
                  onClick={() => setAskClose(false)}
                  autoFocus
                >
                  Continua
                </button>
              </div>
            </>
          ) : (
            <div className="card-actions nol-actions">
              <button
                className="btn ghost"
                onClick={softClose}
                type="button"
                disabled={azione !== null && firmato}
              >
                {conferma || pronto ? "Chiudi" : "Annulla"}
              </button>
              <button
                className={`btn ${touch || firmato ? "primary" : ""}`}
                onClick={() => esegui("scarica")}
                disabled={azione !== null}
                type="button"
              >
                {azione === "scarica" || azione === "archivia"
                  ? "Preparo il PDF…"
                  : firmato && !pronto
                    ? "Salva firmato"
                    : "Scarica PDF"}
              </button>
              {touch ? null : (
                <button
                  className={`btn ${firmato ? "" : "primary"}`}
                  onClick={() => esegui("stampa")}
                  disabled={azione !== null}
                  type="button"
                >
                  {azione === "stampa" ? "Preparo la stampa…" : "Stampa"}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
