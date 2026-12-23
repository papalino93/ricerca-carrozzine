"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CommessaRecord } from "@/lib/commesse-types";
import { importoPerCampo, parseImporto } from "@/lib/commesse-form";
import { networkErrorMessage } from "@/lib/fetch-json";
import { todayIso } from "@/lib/dates";
import { AutocompleteInput } from "./AutocompleteInput";
import { TappeCommessa } from "./CommessePezzi";
import { useConfirm } from "./ConfirmDialog";

export interface ClienteSuggerito {
  nome: string;
  telefono: string | null;
}

interface Valori {
  cliente: string;
  indirizzo: string;
  telefono: string;
  cellulare: string;
  vendita: boolean;
  riparazione: boolean;
  operatore: string;
  fornitore: string;
  numeroOrdineCliente: string;
  richiesteParticolari: string;
  dataOrdine: string;
  saldo: string;
  richiestaMedica: boolean;
  documentazione: boolean;
  documentazioneDiagnostica: boolean;
  altro: boolean;
  controlloFinale: "" | "ok" | "problema";
  noteChiusura: string;
  prontaIl: string;
  ritirataIl: string;
}

const TIPI = [
  { label: "Vendita", vendita: true, riparazione: false },
  { label: "Riparazione", vendita: false, riparazione: true },
  { label: "Entrambe", vendita: true, riparazione: true },
] as const;

const SERVE_ANCHE = [
  ["richiestaMedica", "Prescrizione medica"],
  ["documentazione", "Documentazione"],
  ["documentazioneDiagnostica", "Referto diagnostico"],
  ["altro", "Altro"],
] as const;

// Un valore che non è una data (cella toccata a mano) apparirebbe comunque
// vuoto nel campo: così il confronto con i dati iniziali non lo vede come
// una modifica e il salvataggio non lo cancella di nascosto.
const dataPerCampo = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : "");

function valoriIniziali(c: CommessaRecord | null, noto?: ClienteSuggerito): Valori {
  return {
    cliente: c?.cliente ?? noto?.nome ?? "",
    indirizzo: c?.indirizzo ?? "",
    telefono: c?.telefono ?? noto?.telefono ?? "",
    cellulare: c?.cellulare ?? "",
    // Di default "Vendita": è il caso più frequente, e resta un clic per
    // passare a "Riparazione".
    vendita: c ? c.vendita : true,
    riparazione: c ? c.riparazione : false,
    operatore: c?.operatore ?? "",
    fornitore: c?.fornitore ?? "",
    numeroOrdineCliente: c?.numeroOrdineCliente ?? "",
    richiesteParticolari: c?.richiesteParticolari ?? "",
    dataOrdine: c ? dataPerCampo(c.dataOrdine) : todayIso(),
    saldo: importoPerCampo(c?.saldo ?? null),
    richiestaMedica: c?.richiestaMedica ?? false,
    documentazione: c?.documentazione ?? false,
    documentazioneDiagnostica: c?.documentazioneDiagnostica ?? false,
    altro: c?.altro ?? false,
    controlloFinale: c?.controlloFinale ?? "",
    noteChiusura: c?.noteChiusura ?? "",
    prontaIl: dataPerCampo(c?.prontaIl ?? null),
    ritirataIl: dataPerCampo(c?.ritirataIl ?? null),
  };
}

/** Il cliente passato nell'indirizzo, con il telefono se è in anagrafica. */
function clienteNoto(clienti: ClienteSuggerito[], nome?: string): ClienteSuggerito | undefined {
  const cercato = nome?.trim();
  if (!cercato) return undefined;
  const trovato = clienti.find((c) => c.nome.toLowerCase() === cercato.toLowerCase());
  return { nome: trovato?.nome ?? cercato, telefono: trovato?.telefono ?? null };
}

function perApi(valori: Valori): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(valori).map(([campo, v]) => [
      campo,
      campo === "saldo" ? parseImporto(v) : typeof v === "string" ? v.trim() || null : v,
    ])
  );
}

/** I soli campi toccati, nel formato dell'API: due persone che correggono
 * cose diverse della stessa scheda non si annullano il lavoro a vicenda. */
function modifiche(prima: Valori, ora: Valori): Record<string, unknown> {
  const a = perApi(prima);
  return Object.fromEntries(Object.entries(perApi(ora)).filter(([campo, v]) => v !== a[campo]));
}

type Errori = Partial<Record<"cliente" | "telefono" | "saldo" | "dataOrdine", string>>;

/** Un cambio di stato offerto in testa alla scheda. Salva anche quello che è
 * scritto nel modulo: chi corregge il prezzo e preme subito "Segna ritirata"
 * non deve perdere la correzione. */
export interface PassoCommessa {
  label: string;
  stato: CommessaRecord["stato"];
  className: string;
}

interface CommessaFormProps {
  /** null = commessa nuova. */
  commessa: CommessaRecord | null;
  /** Per una commessa nuova: il cliente dalla cui scheda si arriva. */
  clienteIniziale?: string;
  clienti: ClienteSuggerito[];
  operatori: string[];
  /** Tutti i campi (Amministrazione) o solo quelli che servono al banco. */
  completo?: boolean;
  /** Deve lanciare se il salvataggio non riesce: il modulo resta aperto con
   * quello che è stato scritto e mostra il motivo. */
  onSalva: (dati: Record<string, unknown>) => Promise<void>;
  onAnnulla: () => void;
  onModificato?: (modificato: boolean) => void;
  /** Solo per una scheda esistente: tappe raggiunte e cambi di stato. */
  passi?: PassoCommessa[];
  /** Accanto ai cambi di stato (stampa, telefono…). */
  accantoAiPassi?: React.ReactNode;
  /** Comandi in più accanto a "Salva" (elimina…). */
  comandi?: React.ReactNode;
  notaSaldo?: string;
}

export function CommessaForm({
  commessa,
  clienteIniziale,
  clienti,
  operatori,
  completo = false,
  onSalva,
  onAnnulla,
  onModificato,
  passi = [],
  accantoAiPassi,
  comandi,
  notaSaldo,
}: CommessaFormProps) {
  const id = useId();
  const confirmAction = useConfirm();
  const [prima] = useState(() => valoriIniziali(commessa, clienteNoto(clienti, clienteIniziale)));
  const [form, setForm] = useState(prima);
  const [errori, setErrori] = useState<Errori>({});
  const [erroreInvio, setErroreInvio] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  // Lo stato arriva al pulsante solo al render successivo: due clic
  // ravvicinati partirebbero entrambi.
  const inInvio = useRef(false);
  // Telefono compilato da noi scegliendo un cliente: se poi si sceglie
  // un'altra persona va sostituito, altrimenti resta il numero della prima.
  const telefonoSuggerito = useRef<string | null>(clienteIniziale ? prima.telefono || null : null);

  const nuova = commessa === null;
  const modificato = Object.keys(modifiche(prima, form)).length > 0;

  useEffect(() => {
    onModificato?.(modificato);
  }, [modificato, onModificato]);
  useEffect(() => () => onModificato?.(false), [onModificato]);

  useEffect(() => {
    if (!modificato) return;
    const avvisa = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avvisa);
    return () => window.removeEventListener("beforeunload", avvisa);
  }, [modificato]);

  function cambia(campi: Partial<Valori>) {
    setForm((f) => ({ ...f, ...campi }));
    setErrori((e) => {
      const restano = { ...e };
      for (const campo of Object.keys(campi)) {
        delete restano[(campo === "cellulare" ? "telefono" : campo) as keyof Errori];
      }
      return restano;
    });
  }

  function controlla(): Errori {
    const e: Errori = {};
    if (!form.cliente.trim()) e.cliente = "Scrivi il nome del cliente";
    const recapiti = [form.telefono, form.cellulare];
    // Una scheda vecchia senza recapito resta modificabile: l'obbligo vale
    // per le nuove e per chi ne cancella uno che c'era.
    if (!recapiti.some((t) => t.trim())) {
      if (nuova || prima.telefono || prima.cellulare) {
        e.telefono = completo ? "Serve almeno un telefono o un cellulare" : "Serve un numero per avvisare il cliente";
      }
    } else if (
      form.telefono !== prima.telefono &&
      form.telefono.trim() &&
      form.telefono.replace(/\D/g, "").length < 6
    ) {
      e.telefono = "Numero incompleto: controllalo";
    }
    if (parseImporto(form.saldo) === "errore") e.saldo = "Importo non valido: scrivi ad esempio 120,50";
    if (nuova && !form.dataOrdine) e.dataOrdine = "Indica la data dell'ordine";
    return e;
  }

  async function invia(extra: Record<string, unknown> = {}) {
    if (inInvio.current) return;
    const trovati = controlla();
    setErrori(trovati);
    setErroreInvio(null);
    const primo = (["cliente", "telefono", "dataOrdine", "saldo"] as const).find((c) => trovati[c]);
    if (primo) {
      document.getElementById(`${id}-${primo}`)?.focus();
      return;
    }
    inInvio.current = true;
    try {
      if (
        nuova &&
        !form.richiesteParticolari.trim() &&
        !(await confirmAction({
          title: "Creare la commessa senza dire cosa ordina?",
          description: "Il campo «Cosa ordina il cliente» è vuoto: dalla scheda non si capirà cosa preparare.",
          confirmLabel: "Crea comunque",
        }))
      ) {
        return;
      }
      setSalvando(true);
      // Di una scheda nuova si manda tutto, anche ciò che è rimasto com'era.
      const dati = nuova ? perApi(form) : modifiche(prima, form);
      await onSalva({ ...dati, ...extra });
    } catch (err) {
      setErroreInvio(networkErrorMessage(err));
    } finally {
      inInvio.current = false;
      setSalvando(false);
    }
  }

  const errore = (campo: keyof Errori) =>
    errori[campo] ? (
      <p className="commesse-errore" id={`${id}-${campo}-errore`} role="alert">
        {errori[campo]}
      </p>
    ) : null;
  const aria = (campo: keyof Errori) => ({
    "aria-invalid": errori[campo] ? true : undefined,
    "aria-describedby": errori[campo] ? `${id}-${campo}-errore` : undefined,
  });

  const mostraCellulare = completo || Boolean(prima.cellulare);
  // Un operatore tolto dall'elenco resta quello che ha preso l'ordine: senza
  // questa voce il menu mostrerebbe "—" su una scheda che un nome ce l'ha.
  const nomiOperatori =
    prima.operatore && !operatori.includes(prima.operatore) ? [prima.operatore, ...operatori] : operatori;

  return (
    <form
      className="commesse-form"
      noValidate
      aria-busy={salvando}
      onSubmit={(e) => {
        e.preventDefault();
        void invia();
      }}
    >
      {commessa ? (
        <div className="commesse-testata">
          <TappeCommessa commessa={commessa} />
          <div className="commesse-testata-azioni">
            {passi.map((p) => (
              <button
                key={p.stato}
                type="button"
                className={p.className}
                disabled={salvando}
                onClick={() => void invia({ stato: p.stato })}
              >
                {p.label}
              </button>
            ))}
            {accantoAiPassi}
          </div>
        </div>
      ) : null}
      <fieldset disabled={salvando}>
        <div className="form-grid">
          <div className={`field ${errori.cliente ? "commesse-field-errore" : ""}`}>
            <label htmlFor={`${id}-cliente`}>Cliente</label>
            <AutocompleteInput
              id={`${id}-cliente`}
              value={form.cliente}
              onChange={(v) => cambia({ cliente: v })}
              options={clienti.map((c) => ({ value: c.nome, sublabel: c.telefono }))}
              onSelect={(o) => {
                if (!form.telefono.trim() || form.telefono === telefonoSuggerito.current) {
                  telefonoSuggerito.current = o.sublabel ?? null;
                  cambia({ telefono: o.sublabel ?? "" });
                }
              }}
              placeholder={nuova ? "Nome e cognome" : undefined}
              autoFocus={nuova}
            />
            {errore("cliente")}
          </div>
          <div className={`field ${errori.telefono ? "commesse-field-errore" : ""}`}>
            <label htmlFor={`${id}-telefono`}>Telefono</label>
            <input
              id={`${id}-telefono`}
              type="tel"
              autoComplete="off"
              value={form.telefono}
              onChange={(e) => cambia({ telefono: e.target.value })}
              {...aria("telefono")}
            />
            {errore("telefono")}
          </div>
          {mostraCellulare ? (
            <div className="field">
              <label htmlFor={`${id}-cellulare`}>Cellulare</label>
              <input
                id={`${id}-cellulare`}
                type="tel"
                autoComplete="off"
                value={form.cellulare}
                onChange={(e) => cambia({ cellulare: e.target.value })}
              />
            </div>
          ) : null}
          {completo ? (
            <div className="field">
              <label htmlFor={`${id}-indirizzo`}>Indirizzo</label>
              <input
                id={`${id}-indirizzo`}
                autoComplete="off"
                value={form.indirizzo}
                onChange={(e) => cambia({ indirizzo: e.target.value })}
              />
            </div>
          ) : null}

          {/* La cosa più importante della scheda: senza, resta una commessa
              che non dice cosa è stato ordinato. Occupa due colonne e sta in
              alto perché è la prima cosa che si scrive prendendo l'ordine. */}
          <div className="field commesse-largo">
            <label htmlFor={`${id}-articolo`}>Cosa ordina il cliente</label>
            <textarea
              id={`${id}-articolo`}
              rows={3}
              placeholder="Modello, misura, colore, quantità…"
              value={form.richiesteParticolari}
              onChange={(e) => cambia({ richiesteParticolari: e.target.value })}
            />
          </div>

          <div className="field" role="group" aria-labelledby={`${id}-tipo`}>
            <span className="commesse-label" id={`${id}-tipo`}>
              Che lavoro è?
            </span>
            {/* Una scelta sola fra tre: con due interruttori separati, chi
                passava da Vendita a Riparazione lasciava accese entrambe. */}
            <div className="commesse-scelta">
              {TIPI.map((t) => {
                const attivo = form.vendita === t.vendita && form.riparazione === t.riparazione;
                return (
                  <button
                    key={t.label}
                    type="button"
                    aria-pressed={attivo}
                    onClick={() => cambia({ vendita: t.vendita, riparazione: t.riparazione })}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className={`field ${errori.saldo ? "commesse-field-errore" : ""}`}>
            <label htmlFor={`${id}-saldo`}>Prezzo da saldare alla consegna</label>
            <div className="field-euro">
              <span className="field-euro-sign" aria-hidden="true">
                €
              </span>
              <input
                id={`${id}-saldo`}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0,00"
                value={form.saldo}
                onChange={(e) => cambia({ saldo: e.target.value })}
                {...aria("saldo")}
              />
            </div>
            {errore("saldo")}
            {notaSaldo ? <p className="hint">{notaSaldo}</p> : null}
          </div>
          <div className="field">
            <label htmlFor={`${id}-operatore`}>Operatore</label>
            <select
              id={`${id}-operatore`}
              value={form.operatore}
              onChange={(e) => cambia({ operatore: e.target.value })}
            >
              <option value="">—</option>
              {nomiOperatori.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-fornitore`}>Fornitore (facoltativo)</label>
            <input
              id={`${id}-fornitore`}
              autoComplete="off"
              placeholder="Da chi si ordina"
              value={form.fornitore}
              onChange={(e) => cambia({ fornitore: e.target.value })}
            />
          </div>
          <div className={`field ${errori.dataOrdine ? "commesse-field-errore" : ""}`}>
            <label htmlFor={`${id}-dataOrdine`}>Data ordine</label>
            <input
              id={`${id}-dataOrdine`}
              type="date"
              value={form.dataOrdine}
              onChange={(e) => cambia({ dataOrdine: e.target.value })}
              {...aria("dataOrdine")}
            />
            {errore("dataOrdine")}
          </div>
          {completo ? (
            <>
              <div className="field">
                <label htmlFor={`${id}-ordine-cliente`}>N. ordine cliente (facoltativo)</label>
                <input
                  id={`${id}-ordine-cliente`}
                  autoComplete="off"
                  placeholder="Numero usato dal cliente nei suoi sistemi"
                  value={form.numeroOrdineCliente}
                  onChange={(e) => cambia({ numeroOrdineCliente: e.target.value })}
                />
              </div>
              <div className="field commesse-largo" role="group" aria-labelledby={`${id}-serve`}>
                <span className="commesse-label" id={`${id}-serve`}>
                  Serve anche
                </span>
                <div className="chips">
                  {SERVE_ANCHE.map(([campo, label]) => (
                    <button
                      key={campo}
                      type="button"
                      className={`chip ${form[campo] ? "active" : ""}`}
                      aria-pressed={form[campo]}
                      onClick={() => cambia({ [campo]: !form[campo] })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>

        {completo && commessa ? (
          <div className="form-grid commesse-chiusura">
            <h3 className="commesse-largo">Controllo e chiusura</h3>
            <div className="field commesse-largo" role="group" aria-labelledby={`${id}-controllo`}>
              <span className="commesse-label" id={`${id}-controllo`}>
                Controllo finale
              </span>
              <div className="chips">
                {(
                  [
                    ["ok", "Tutto ok"],
                    ["problema", "Da sistemare"],
                  ] as const
                ).map(([valore, label]) => (
                  <button
                    key={valore}
                    type="button"
                    className={`chip ${form.controlloFinale === valore ? "active" : ""}`}
                    aria-pressed={form.controlloFinale === valore}
                    onClick={() => cambia({ controlloFinale: form.controlloFinale === valore ? "" : valore })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="field commesse-largo">
              <label htmlFor={`${id}-note`}>Note di chiusura</label>
              <textarea
                id={`${id}-note`}
                rows={2}
                value={form.noteChiusura}
                onChange={(e) => cambia({ noteChiusura: e.target.value })}
              />
            </div>
            {/* Le date si segnano da sole al cambio di stato: qui si
                correggono, quindi compaiono solo per le tappe raggiunte. */}
            {commessa.stato !== "in_lavorazione" ? (
              <div className="field">
                <label htmlFor={`${id}-pronta`}>Avvisato il</label>
                <input
                  id={`${id}-pronta`}
                  type="date"
                  value={form.prontaIl}
                  onChange={(e) => cambia({ prontaIl: e.target.value })}
                />
              </div>
            ) : null}
            {commessa.stato === "ritirata" ? (
              <div className="field">
                <label htmlFor={`${id}-ritirata`}>Ritirato il</label>
                <input
                  id={`${id}-ritirata`}
                  type="date"
                  value={form.ritirataIl}
                  onChange={(e) => cambia({ ritirataIl: e.target.value })}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {erroreInvio ? (
          <div className="banner error" role="alert">
            {erroreInvio}
          </div>
        ) : null}

        <div className="commesse-form-azioni">
          <button className="btn primary" type="submit" disabled={salvando || (!nuova && !modificato)}>
            {salvando ? "Salvataggio…" : nuova ? "Crea commessa" : "Salva modifiche"}
          </button>
          <button className="btn ghost" type="button" onClick={onAnnulla}>
            {nuova || modificato ? "Annulla" : "Chiudi"}
          </button>
          {comandi ? <span className="commesse-form-extra">{comandi}</span> : null}
        </div>
      </fieldset>
    </form>
  );
}
