"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { addDaysIso, todayIso } from "@/lib/dates";
import { parseNumero } from "@/lib/importo";
import { fmtDateIt } from "@/lib/noleggi-ui";
import { useModalA11y } from "./useModalA11y";
import { AutocompleteInput } from "./AutocompleteInput";
import { CampiIndirizzo, useIndirizzoCliente } from "./CampiIndirizzo";
import type { Device } from "@/lib/device-types";
import {
  calcolaTotale,
  findTariffa,
  fmtEuro,
  sottocategoriaSenzaTariffaSpecifica,
  type Tariffa,
  type TariffaUnita,
} from "@/lib/tariffe-types";
import "@/app/styles/noleggi.css";

interface QuickRentModalProps {
  device: Device;
  tariffe: Tariffa[];
  /** Anagrafica clienti, solo nome e telefono: suggerisce i nomi già noti nel
   * campo Cliente e precompila il telefono se corrisponde esattamente. */
  clienti: { nome: string; telefono: string | null }[];
  /** Cliente già scelto, arrivando dalla sua scheda. */
  clienteIniziale?: string;
  onClose: () => void;
  /**
   * L'elenco aggiornato dopo il noleggio. Il chiamante decide cosa fare
   * dopo (es. mostrare il verbale di consegna) e possiede quello stato: se
   * lo facesse questa modale, e il chiamante è una card che il nuovo stato
   * "noleggiato" fa sparire dai risultati filtrati, il verbale sparirebbe
   * con lei prima che l'operatore lo veda.
   */
  onRented: (devices: Device[]) => void;
  /** Il salvataggio non è riuscito: il chiamante rilegge il magazzino, così
   * se un'altra postazione ha già noleggiato l'ausilio lo si vede subito. */
  onFailed?: () => void;
}

/** Oltre questi limiti la data è quasi sempre un mese o un anno digitato
 * male: si chiede conferma, senza impedire i casi veri. */
const MAX_GIORNI_FUTURO = 14;
const MAX_GIORNI_PASSATO = 60;

type Campo = "cliente" | "dal" | "prezzo" | "costoConsegna";

function unitaLabel(unita: TariffaUnita): string {
  return unita === "settimana" ? "alla settimana" : "al giorno";
}

function importoIniziale(n: number | null | undefined): string {
  return n == null ? "" : n.toFixed(2).replace(".", ",");
}

// Noleggio diretto dalla ricerca: stessa operazione della scheda
// dispositivo in admin, ma richiamabile subito dalla card di un ausilio
// disponibile. Nessun permesso nuovo: chi arriva qui è già autenticato come
// chiunque acceda all'amministrazione (un solo livello di accesso).
export function QuickRentModal({
  device,
  tariffe,
  clienti,
  clienteIniziale,
  onClose,
  onRented,
  onFailed,
}: QuickRentModalProps) {
  const [cliente, setCliente] = useState(clienteIniziale ?? "");
  const [telefonoIniziale] = useState(
    () => clienti.find((c) => c.nome.toLowerCase() === clienteIniziale?.toLowerCase())?.telefono ?? ""
  );
  const [telefono, setTelefono] = useState(telefonoIniziale);
  /** Ultimo telefono messo da noi scegliendo un cliente: se l'operatore
   * corregge la scelta va sostituito, altrimenti resterebbe il numero del
   * cliente sbagliato. Un numero scritto a mano invece non si tocca. */
  const telefonoSuggerito = useRef<string | null>(telefonoIniziale || null);
  const recapito = useIndirizzoCliente(clienti, clienteIniziale);
  const [dal, setDal] = useState(todayIso());
  const tariffa = findTariffa(tariffe, device.categoria, device.sottocategoria);
  const mismatchSottocategoria = sottocategoriaSenzaTariffaSpecifica(
    tariffe,
    device.categoria,
    device.sottocategoria
  );
  // Prefillato dal tariffario, ma modificabile per questo singolo noleggio
  // (es. uno sconto concordato). Se la categoria non ha una tariffa il campo
  // spariva e il noleggio partiva senza prezzo: ora si può comunque
  // scriverne uno, scegliendo l'unità.
  const [prezzo, setPrezzo] = useState(importoIniziale(tariffa?.importo));
  const [unita, setUnita] = useState<TariffaUnita>(tariffa?.unita ?? "giorno");
  const [costoConsegna, setCostoConsegna] = useState(importoIniziale(tariffa?.costoConsegna));
  const [nota, setNota] = useState("");
  const [saving, setSaving] = useState(false);
  // Un ref, non solo lo stato: due tocchi ravvicinati su "Conferma" partono
  // entrambi prima che React ridisegni il pulsante disabilitato.
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Campo, string>>>({});
  const [confirmDate, setConfirmDate] = useState(false);
  const [askClose, setAskClose] = useState(false);

  const dirty =
    cliente.trim() !== (clienteIniziale ?? "") || telefono.trim() !== telefonoIniziale || recapito.modificato || Boolean(nota.trim());

  // Un tocco fuori dalla finestra o Esc dopo aver già scritto nome e
  // telefono faceva perdere tutto: ora si chiede prima.
  function softClose() {
    if (savingRef.current) return;
    if (dirty) setAskClose(true);
    else onClose();
  }
  const dialogRef = useModalA11y(softClose);

  // Si parte dal nome del cliente: useModalA11y lascia stare il fuoco se è
  // già dentro la finestra, altrimenti lo darebbe alla finestra stessa.
  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>("#nol-cliente")?.focus();
  }, [dialogRef]);

  // parseNumero, non Number(x.replace(",", ".")): un importo ≥ 1000€
  // scritto con il punto delle migliaia (es. "1.200,00") diventerebbe
  // altrimenti NaN, e il noleggio verrebbe confermato senza tariffa.
  const prezzoNum = parseNumero(prezzo);
  const costoConsegnaNum = parseNumero(costoConsegna);
  const conTariffa = prezzoNum != null && prezzoNum > 0;
  // Il rientro previsto non è un campo del form (rentDevice lo calcola da
  // sé, 30 giorni): la stima usa la stessa durata, solo per dare un'idea.
  const totaleStimato = conTariffa ? calcolaTotale(prezzoNum, unita, 30) : null;

  const oggi = todayIso();
  const dataLontana =
    /^\d{4}-\d{2}-\d{2}$/.test(dal) &&
    (dal > addDaysIso(oggi, MAX_GIORNI_FUTURO) || dal < addDaysIso(oggi, -MAX_GIORNI_PASSATO));
  const cifreTelefono = telefono.replace(/\D/g, "").length;

  function clearFieldError(campo: Campo) {
    setFieldErrors((f) => ({ ...f, [campo]: undefined }));
  }

  function validate(): Partial<Record<Campo, string>> {
    const errs: Partial<Record<Campo, string>> = {};
    if (!cliente.trim()) errs.cliente = "Scrivi nome e cognome del cliente.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dal)) errs.dal = "Indica la data di inizio del noleggio.";
    if (prezzo.trim() && (prezzoNum == null || prezzoNum < 0)) {
      errs.prezzo = "Importo non valido: scrivi un numero, es. 3,50.";
    }
    if (costoConsegna.trim() && (costoConsegnaNum == null || costoConsegnaNum < 0)) {
      errs.costoConsegna = "Importo non valido: scrivi un numero, es. 25.";
    }
    return errs;
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    setAskClose(false);
    const errs = validate();
    setFieldErrors(errs);
    const primo = Object.keys(errs)[0];
    if (primo) {
      setError(null);
      dialogRef.current?.querySelector<HTMLElement>(`#nol-${primo}`)?.focus();
      return;
    }
    if (dataLontana && !confirmDate) {
      setConfirmDate(true);
      setError(null);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/dispositivi/${encodeURIComponent(device.codice)}/eventi`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: "noleggio",
          cliente: cliente.trim().replace(/\s+/g, " "),
          telefono: telefono.trim(),
          ...recapito.valori,
          dal,
          alPrevisto: null,
          tariffaApplicata: conTariffa ? prezzoNum : null,
          tariffaUnita: conTariffa ? unita : null,
          costoConsegna: costoConsegnaNum,
          notaTariffa: tariffa?.nota ?? null,
          notaNoleggio: nota.trim() || null,
        }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Operazione non riuscita");
      onRented(body.devices);
    } catch (err) {
      setError(networkErrorMessage(err));
      savingRef.current = false;
      setSaving(false);
      onFailed?.();
    }
  }

  const dettagli = [
    device.categoria,
    device.sottocategoria,
    device.larghezza != null ? `seduta ${device.larghezza} cm` : null,
  ].filter(Boolean);

  // Si apre solo dopo un clic, quindi mai durante il rendering sul server.
  return createPortal(
    <div className="modal-overlay" role="presentation" onClick={softClose}>
      <div
        ref={dialogRef}
        className="modal nol-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-rent-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 id="quick-rent-title">Nuovo noleggio</h3>
          <button
            className="modal-close"
            onClick={softClose}
            aria-label="Chiudi"
            type="button"
            disabled={saving}
          >
            ×
          </button>
        </div>

        <div className="nol-summary">
          <span className="nol-code">{device.codice}</span>
          <div>
            <b>
              {device.marca} {device.modello}
            </b>
            <div className="nol-muted">{dettagli.join(" · ")}</div>
          </div>
        </div>

        <form
          noValidate
          onSubmit={handleConfirm}
          onKeyDown={(e) => {
            const tag = (e.target as HTMLElement).tagName;
            if (e.key === "Enter" && tag !== "TEXTAREA" && tag !== "BUTTON") {
              e.preventDefault();
            }
          }}
        >
          {/* Esc con i suggerimenti aperti chiude solo quelli, non la finestra. */}
          <div
            className="field"
            onBlur={() => void recapito.cerca(cliente)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && e.currentTarget.querySelector(".autocomplete-menu")) {
                e.stopPropagation();
              }
            }}
          >
            <label htmlFor="nol-cliente">Cliente</label>
            <AutocompleteInput
              id="nol-cliente"
              value={cliente}
              onChange={(v) => {
                setCliente(v);
                clearFieldError("cliente");
              }}
              options={clienti.map((c) => ({ value: c.nome, sublabel: c.telefono }))}
              onSelect={(o) => {
                void recapito.cerca(o.value);
                if (!telefono.trim() || telefono === telefonoSuggerito.current) {
                  telefonoSuggerito.current = o.sublabel ?? null;
                  setTelefono(o.sublabel ?? "");
                }
              }}
              placeholder="Nome e cognome"
              disabled={saving}
            />
            {fieldErrors.cliente ? (
              <p className="nol-field-error" role="alert">
                {fieldErrors.cliente}
              </p>
            ) : null}
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="nol-telefono">Telefono</label>
              <input
                id="nol-telefono"
                type="tel"
                autoComplete="off"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                placeholder="es. 333 123 4567"
                disabled={saving}
              />
              {/* Solo un avviso: un interno o "chiamare la figlia" sono
                  scelte legittime dell'operatore. */}
              {cifreTelefono > 0 && cifreTelefono < 6 ? (
                <p className="nol-muted">Il numero sembra incompleto.</p>
              ) : null}
            </div>
            <div className="field">
              <label htmlFor="nol-dal">Inizio noleggio</label>
              <input
                id="nol-dal"
                type="date"
                value={dal}
                onChange={(e) => {
                  setDal(e.target.value);
                  setConfirmDate(false);
                  clearFieldError("dal");
                }}
                aria-invalid={Boolean(fieldErrors.dal)}
                disabled={saving}
              />
              {fieldErrors.dal ? (
                <p className="nol-field-error" role="alert">
                  {fieldErrors.dal}
                </p>
              ) : null}
              {dal !== oggi ? (
                <button
                  type="button"
                  className="nol-linkbtn"
                  onClick={() => {
                    setDal(oggi);
                    setConfirmDate(false);
                    clearFieldError("dal");
                  }}
                >
                  Usa la data di oggi
                </button>
              ) : null}
            </div>
          </div>

          <CampiIndirizzo id="nol" valori={recapito.valori} onChange={recapito.setValori} disabled={saving} />

          <fieldset className="nol-fieldset" disabled={saving}>
            <legend>Tariffa</legend>
            {!tariffa ? (
              <p className="nol-muted nol-gap">
                Nel tariffario non c&apos;è un prezzo per “{device.categoria}”: scrivilo qui se
                concordato, oppure lascia vuoto.
              </p>
            ) : null}
            {mismatchSottocategoria ? (
              <p className="nol-muted nol-gap">
                Per “{device.sottocategoria}” non c&apos;è una tariffa specifica: è stata applicata
                quella generale di “{device.categoria}”.
              </p>
            ) : null}
            <div className="field-row nol-tariffa-row">
              <div className="field">
                <label htmlFor="nol-prezzo">Euro {unitaLabel(unita)}</label>
                <input
                  id="nol-prezzo"
                  value={prezzo}
                  onChange={(e) => {
                    setPrezzo(e.target.value);
                    clearFieldError("prezzo");
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="es. 3,50"
                  aria-invalid={Boolean(fieldErrors.prezzo)}
                />
                {fieldErrors.prezzo ? (
                  <p className="nol-field-error" role="alert">
                    {fieldErrors.prezzo}
                  </p>
                ) : null}
              </div>
              {!tariffa ? (
                <div className="field">
                  <label htmlFor="nol-unita">Unità</label>
                  <select
                    id="nol-unita"
                    value={unita}
                    onChange={(e) => setUnita(e.target.value as TariffaUnita)}
                  >
                    <option value="giorno">al giorno</option>
                    <option value="settimana">alla settimana</option>
                  </select>
                </div>
              ) : null}
              <div className="field">
                <label htmlFor="nol-costoConsegna">Costo consegna (€)</label>
                <input
                  id="nol-costoConsegna"
                  value={costoConsegna}
                  onChange={(e) => {
                    setCostoConsegna(e.target.value);
                    clearFieldError("costoConsegna");
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="facoltativo"
                  aria-invalid={Boolean(fieldErrors.costoConsegna)}
                />
                {fieldErrors.costoConsegna ? (
                  <p className="nol-field-error" role="alert">
                    {fieldErrors.costoConsegna}
                  </p>
                ) : null}
              </div>
            </div>
            {tariffa?.nota ? <p className="nol-muted nol-gap">Nota: {tariffa.nota}</p> : null}
            <p className="nol-muted nol-gap">
              {totaleStimato != null ? (
                <>
                  Stima per 30 giorni: <b>{fmtEuro(totaleStimato)}</b>
                  {costoConsegnaNum != null && costoConsegnaNum > 0
                    ? ` + consegna ${fmtEuro(costoConsegnaNum)}`
                    : ""}
                </>
              ) : (
                "Senza importo il noleggio viene registrato senza tariffa."
              )}
              {tariffa && prezzoNum !== tariffa.importo
                ? ` · da tariffario ${fmtEuro(tariffa.importo)} ${unitaLabel(tariffa.unita)}`
                : ""}
            </p>
          </fieldset>

          <div className="field">
            <label htmlFor="nol-nota">Nota interna (facoltativa)</label>
            <textarea
              id="nol-nota"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Es. consegna al piano 3, ritiro concordato per venerdì…"
              rows={2}
              maxLength={2000}
              disabled={saving}
            />
            <p className="nol-muted">Resta in magazzino, non viene stampata sul contratto.</p>
          </div>

          <div className="nol-actions-bar">
            {confirmDate ? (
              <div className="banner nol-warn" role="alert">
                L&apos;inizio del noleggio è il {fmtDateIt(dal)}, lontano da oggi. Se è giusto premi
                “Sì, conferma”.
              </div>
            ) : null}
            {error ? (
              <div className="banner error" role="alert">
                {error}
              </div>
            ) : null}
            {askClose ? (
              <>
                <div className="banner nol-warn" role="alert">
                  Il noleggio non è ancora registrato. Vuoi uscire e perdere quello che hai scritto?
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
                <button className="btn ghost" type="button" onClick={softClose} disabled={saving}>
                  Annulla
                </button>
                <button className="btn primary" type="submit" disabled={saving}>
                  {saving ? "Salvataggio…" : confirmDate ? "Sì, conferma" : "Conferma noleggio"}
                </button>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
