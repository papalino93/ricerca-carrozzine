"use client";

import { useMemo, useRef, useState } from "react";
import { COMMESSA_STATUS_LABEL, type CommessaRecord } from "@/lib/commesse-types";
import { networkErrorMessage } from "@/lib/fetch-json";
import {
  FERMA_GG,
  cercaCommesse,
  createCommessaRequest,
  deleteCommessaRequest,
  fmtEuro,
  giorniFerma,
  isFerma,
  patchCommessaRequest,
  tipoCommessa,
} from "@/lib/commesse-form";
import { Toast } from "./Toast";
import { useConfirm } from "./ConfirmDialog";
import { CommessaForm, type ClienteSuggerito, type PassoCommessa } from "./CommessaForm";
import {
  AvvisoCreata,
  LinkStampa,
  StatoCommessa,
  Telefono,
  quandoCommessa,
  type AppenaCreata,
} from "./CommessePezzi";
import { useCommesse } from "./useCommesse";
import "@/app/styles/commesse.css";

interface CommesseClientProps {
  initialCommesse: CommessaRecord[];
  puntiPerEuro: number;
  /** Numero di scheda arrivato come parametro nell'indirizzo (es. dalla
   * ricerca nella home): precompila la ricerca, così il clic porta davvero
   * sulla scheda invece che su un elenco intero. */
  initialQuery?: string;
  /** Anagrafica clienti, solo nome e telefono: suggerisce i nomi già noti nel
   * campo Cliente e precompila il telefono se corrisponde esattamente. */
  clienti: ClienteSuggerito[];
  /** Elenco gestito da Impostazioni → Utenti: evita di scrivere a mano il
   * nome di chi ha preso l'ordine ogni volta. */
  operatori: string[];
}

type Vista = "aperte" | "in_lavorazione" | "pronta" | "ferme" | "ritirata";

// Una scheda ritirata è chiusa: il cliente ha portato via la merce e non c'è
// più niente da fare. Resta consultabile in archivio, ma sparisce
// dall'elenco di lavoro, che altrimenti cresce all'infinito e nasconde le
// schede ancora aperte fra decine di pratiche concluse.
const VISTE: { key: Vista; label: string; nota: string; vuota: string }[] = [
  { key: "aperte", label: "Aperte", nota: "tutte quelle in corso", vuota: "Nessuna commessa aperta: sono state tutte ritirate." },
  { key: "in_lavorazione", label: "Da avvisare", nota: "ordinate, in attesa", vuota: "Nessun cliente da avvisare." },
  { key: "pronta", label: "Da ritirare", nota: "cliente avvisato", vuota: "Nessuna commessa in attesa di ritiro." },
  {
    key: "ferme",
    label: "Ferme da tempo",
    nota: "da riprendere in mano",
    vuota: `Nessuna commessa ferma: né ordinate da più di ${FERMA_GG.in_lavorazione} giorni, né avvisate da più di ${FERMA_GG.pronta}.`,
  },
  { key: "ritirata", label: "Archivio", nota: "ritirate", vuota: "Nessuna commessa ritirata: l'archivio è vuoto." },
];

function inVista(c: CommessaRecord, vista: Vista): boolean {
  if (vista === "aperte") return c.stato !== "ritirata";
  if (vista === "ferme") return isFerma(c);
  return c.stato === vista;
}

type Ordine = "recenti" | "ferme" | "cliente" | "prezzo";

const ORDINI: Record<Ordine, { label: string; confronta: ((a: CommessaRecord, b: CommessaRecord) => number) | null }> = {
  recenti: { label: "Più recenti", confronta: null },
  ferme: { label: "Ferme da più tempo", confronta: (a, b) => (giorniFerma(b) ?? -1) - (giorniFerma(a) ?? -1) },
  cliente: { label: "Cliente A–Z", confronta: (a, b) => a.cliente.localeCompare(b.cliente, "it") },
  prezzo: { label: "Prezzo più alto", confronta: (a, b) => (b.saldo ?? -1) - (a.saldo ?? -1) },
};

/** Il pulsante pieno è il passo naturale; gli altri servono a saltare una
 * tappa o a correggere un errore. */
const PASSI: Record<CommessaRecord["stato"], PassoCommessa[]> = {
  in_lavorazione: [
    { label: "Segna avvisata", stato: "pronta", className: "btn primary" },
    { label: "Segna ritirata", stato: "ritirata", className: "btn" },
  ],
  pronta: [
    { label: "Segna ritirata", stato: "ritirata", className: "btn primary" },
    { label: "Riporta a Ordinata", stato: "in_lavorazione", className: "btn" },
  ],
  ritirata: [
    { label: "Riporta ad Avvisata", stato: "pronta", className: "btn" },
    { label: "Riporta a Ordinata", stato: "in_lavorazione", className: "btn" },
  ],
};

const PER_VOLTA = 50;

const distinti = (valori: (string | null)[]) =>
  [...new Set(valori.filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b, "it"));

export function CommesseClient({
  initialCommesse,
  puntiPerEuro,
  initialQuery,
  clienti,
  operatori,
}: CommesseClientProps) {
  const confirmAction = useConfirm();
  const { commesse, aggiorna, salvataggioIniziato, toast, showToast } = useCommesse(initialCommesse);
  // Chi arriva da un link con un numero di scheda la trova già aperta, e
  // nella vista giusta anche se è archiviata.
  const [arrivo] = useState(() => {
    const trovate = initialQuery?.trim() ? cercaCommesse(initialCommesse, initialQuery, { conFornitore: true }) : [];
    return {
      vista: trovate.length > 0 && trovate.every((c) => c.stato === "ritirata") ? ("ritirata" as const) : ("aperte" as const),
      aperta: trovate.length === 1 ? trovate[0].numero : null,
    };
  });
  const [query, setQuery] = useState(initialQuery ?? "");
  const [vista, setVista] = useState<Vista>(arrivo.vista);
  const [fornitore, setFornitore] = useState("");
  const [operatore, setOperatore] = useState("");
  const [ordine, setOrdine] = useState<Ordine>("recenti");
  const [quante, setQuante] = useState(PER_VOLTA);
  const [creating, setCreating] = useState(false);
  const [creata, setCreata] = useState<AppenaCreata | null>(null);
  const [open, setOpen] = useState<string | null>(arrivo.aperta);
  // Dopo un salvataggio il riquadro riparte dai dati appena scritti.
  const [salvataggi, setSalvataggi] = useState(0);
  const modificato = useRef(false);
  const inSalvataggio = useRef(false);

  const fornitori = useMemo(() => distinti(commesse.map((c) => c.fornitore)), [commesse]);
  const operatoriUsati = useMemo(() => distinti(commesse.map((c) => c.operatore)), [commesse]);

  // Ricerca e filtri si applicano prima della divisione per stato, così i
  // contatori dicono dove sono finiti i risultati: chi cerca una scheda già
  // chiusa vede "Archivio 1" invece di un elenco vuoto.
  const cercate = useMemo(
    () =>
      cercaCommesse(commesse, query, { conFornitore: true }).filter(
        (c) => (!fornitore || c.fornitore === fornitore) && (!operatore || c.operatore === operatore)
      ),
    [commesse, query, fornitore, operatore]
  );
  const elenco = useMemo(() => {
    const visibili = cercate.filter((c) => inVista(c, vista));
    const { confronta } = ORDINI[ordine];
    return confronta ? [...visibili].sort(confronta) : visibili;
  }, [cercate, vista, ordine]);

  const daIncassare = useMemo(
    () => commesse.reduce((tot, c) => (c.stato === "ritirata" ? tot : tot + (c.saldo ?? 0)), 0),
    [commesse]
  );
  const aperte = commesse.filter((c) => c.stato !== "ritirata").length;
  const filtrato = Boolean(query.trim() || fornitore || operatore);

  function cambiaVista(v: Vista) {
    setVista(v);
    setQuante(PER_VOLTA);
  }

  function azzeraFiltri() {
    setQuery("");
    setFornitore("");
    setOperatore("");
  }

  async function siPuoChiudere(): Promise<boolean> {
    // Mentre un salvataggio è in corso non si apre né si chiude niente: la
    // risposta arriverebbe su un riquadro che mostra ormai altro.
    if (inSalvataggio.current) return false;
    if (!modificato.current) return true;
    const ok = await confirmAction({
      title: "Lasciare senza salvare?",
      description: "Le modifiche scritte in questa scheda andranno perse.",
      confirmLabel: "Non salvare",
      tone: "danger",
    });
    if (ok) modificato.current = false;
    return ok;
  }

  async function apriNuova() {
    if (!(await siPuoChiudere())) return;
    setOpen(null);
    setCreata(null);
    setCreating((v) => !v);
  }

  async function apri(numero: string) {
    if (!(await siPuoChiudere())) return;
    setCreating(false);
    setOpen((o) => (o === numero ? null : numero));
  }

  async function durante<T>(operazione: () => Promise<T>): Promise<T> {
    inSalvataggio.current = true;
    salvataggioIniziato();
    try {
      return await operazione();
    } finally {
      inSalvataggio.current = false;
    }
  }

  async function crea(dati: Record<string, unknown>) {
    const body = await durante(() => createCommessaRequest(dati));
    aggiorna(body.commesse);
    modificato.current = false;
    setCreating(false);
    azzeraFiltri();
    cambiaVista("aperte");
    setCreata({ ...body.commessa, giaPresente: Boolean(body.giaPresente) });
    window.scrollTo({ top: 0 });
  }

  async function salva(c: CommessaRecord, dati: Record<string, unknown>) {
    const { stato } = dati as { stato?: CommessaRecord["stato"] };
    const body = await durante(() => patchCommessaRequest(c.numero, dati));
    aggiorna(body.commesse);
    modificato.current = false;
    setSalvataggi((n) => n + 1);
    const n = `Commessa n. ${c.numero}`;
    showToast(
      !stato
        ? `${n} aggiornata`
        : stato === "ritirata"
          ? `${n} ritirata: ora è in archivio`
          : `${n}: stato «${COMMESSA_STATUS_LABEL[stato]}»`
    );
    // Se la scheda esce dall'elenco che si sta guardando, il riquadro si
    // chiude con lei.
    const aggiornata = body.commesse.find((x) => x.numero === c.numero);
    if (!aggiornata || !inVista(aggiornata, vista)) setOpen(null);
  }

  async function elimina(c: CommessaRecord) {
    if (
      !(await confirmAction({
        title: `Eliminare la commessa n. ${c.numero}?`,
        description: `La commessa di ${c.cliente} non potrà essere recuperata.${
          c.puntiAssegnati ? " I punti fedeltà già accreditati al cliente restano." : ""
        }`,
        confirmLabel: "Elimina commessa",
        tone: "danger",
      }))
    )
      return;
    try {
      aggiorna((await durante(() => deleteCommessaRequest(c.numero))).commesse);
      modificato.current = false;
      setOpen(null);
      setCreata((x) => (x?.numero === c.numero ? null : x));
      showToast(`Commessa n. ${c.numero} eliminata`);
    } catch (err) {
      showToast(networkErrorMessage(err));
    }
  }

  // Con zero punti per euro il programma è in pausa: niente da dire.
  const notaSaldo = puntiPerEuro <= 0 ? undefined : `Al ritiro genera punti fedeltà per il cliente (${puntiPerEuro.toLocaleString("it-IT")} ${
    puntiPerEuro === 1 ? "punto" : "punti"
  } per euro).`;

  return (
    <div className="wrap wide commesse">
      <header className="page-header with-action">
        <div className="page-header-text">
          <h1>Commesse</h1>
          <p className="sub">
            {aperte === 1 ? "1 aperta" : `${aperte} aperte`}
            {daIncassare > 0 ? ` · ${fmtEuro(daIncassare)} da incassare alla consegna` : ""}
          </p>
        </div>
        {creating ? null : (
          <button className="btn primary" type="button" onClick={apriNuova}>
            + Nuova commessa
          </button>
        )}
      </header>

      {creata ? <AvvisoCreata creata={creata} onChiudi={() => setCreata(null)} /> : null}

      {creating ? (
        <section className="panel" aria-label="Nuova commessa">
          <h2>Nuova commessa</h2>
          <CommessaForm
            completo
            commessa={null}
            clienti={clienti}
            operatori={operatori}
            notaSaldo={notaSaldo}
            onSalva={crea}
            onAnnulla={apriNuova}
            onModificato={(m) => {
              modificato.current = m;
            }}
          />
        </section>
      ) : null}

      <div className="commesse-tessere" role="group" aria-label="Quali commesse mostrare">
        {VISTE.map((v) => {
          const n = cercate.filter((c) => inVista(c, v.key)).length;
          return (
            <button
              key={v.key}
              type="button"
              className={v.key === "ferme" && n > 0 ? "allerta" : ""}
              aria-pressed={vista === v.key}
              onClick={() => cambiaVista(v.key)}
            >
              <b>{n}</b>
              <span>{v.label}</span>
              <small>{v.nota}</small>
            </button>
          );
        })}
      </div>

      <div className="panel commesse-elenco">
        <input
          className="searchbox"
          type="search"
          aria-label="Cerca una commessa"
          placeholder="Numero, cliente, telefono, fornitore o articolo…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setQuante(PER_VOLTA);
          }}
        />
        <div className="commesse-filtri">
          <Filtro etichetta="Fornitore" tutti="Tutti i fornitori" valore={fornitore} voci={fornitori} onChange={setFornitore} />
          <Filtro etichetta="Operatore" tutti="Tutti gli operatori" valore={operatore} voci={operatoriUsati} onChange={setOperatore} />
          <select aria-label="Ordina per" value={ordine} onChange={(e) => setOrdine(e.target.value as Ordine)}>
            {Object.entries(ORDINI).map(([k, o]) => (
              <option key={k} value={k}>
                {o.label}
              </option>
            ))}
          </select>
          {filtrato ? (
            <button type="button" className="btn ghost" onClick={azzeraFiltri}>
              Azzera filtri
            </button>
          ) : null}
        </div>

        {elenco.length === 0 ? (
          <div className="commesse-vuoto">
            {commesse.length === 0 ? (
              <p>Nessuna commessa ancora registrata. La prima si crea con «Nuova commessa».</p>
            ) : filtrato ? (
              <>
                <p>
                  {cercate.length > 0
                    ? `Niente qui con questi filtri, ma altrove ${cercate.length === 1 ? "c'è una commessa" : `ci sono ${cercate.length} commesse`}: guarda i numeri qui sopra.`
                    : "Nessuna commessa corrisponde alla ricerca."}
                </p>
                <button type="button" className="btn" onClick={azzeraFiltri}>
                  Azzera filtri
                </button>
              </>
            ) : (
              <p>{VISTE.find((v) => v.key === vista)?.vuota}</p>
            )}
          </div>
        ) : (
          <>
            <div className="commesse-colonne" aria-hidden="true">
              <span>N.</span>
              <span>Cliente e ordine</span>
              <span>Fornitore</span>
              <span>Prezzo</span>
              <span>Stato</span>
            </div>
            <ul className="commesse-righe">
              {elenco.slice(0, quante).map((c) => {
                const isOpen = open === c.numero;
                return (
                  <li key={c.numero} className={isOpen ? "aperta" : ""}>
                    <button
                      type="button"
                      className="commesse-riga"
                      aria-expanded={isOpen}
                      aria-controls={isOpen ? `commessa-${c.numero}` : undefined}
                      onClick={() => apri(c.numero)}
                    >
                      <span className="commesse-riga-num">{c.numero}</span>
                      <span className="commesse-riga-chi">
                        <strong>{c.cliente}</strong>
                        {c.richiesteParticolari ? <span>{c.richiesteParticolari}</span> : null}
                        <small>
                          {[tipoCommessa(c), quandoCommessa(c), c.operatore].filter(Boolean).join(" · ")}
                        </small>
                      </span>
                      <span className="commesse-riga-fornitore">{c.fornitore}</span>
                      <span className="commesse-riga-prezzo">{c.saldo != null ? fmtEuro(c.saldo) : "—"}</span>
                      <StatoCommessa commessa={c} />
                      <svg className="commesse-freccia" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                    {isOpen ? (
                      <div className="commesse-dettaglio" id={`commessa-${c.numero}`}>
                        <CommessaForm
                          key={salvataggi}
                          completo
                          commessa={c}
                          clienti={clienti}
                          operatori={operatori}
                          notaSaldo={
                            c.puntiAssegnati
                              ? "I punti fedeltà sono già stati accreditati: correggendo il prezzo si aggiusta la differenza."
                              : notaSaldo
                          }
                          onSalva={(dati) => salva(c, dati)}
                          onAnnulla={() => apri(c.numero)}
                          onModificato={(m) => {
                            modificato.current = m;
                          }}
                          passi={PASSI[c.stato]}
                          accantoAiPassi={
                            <>
                              <LinkStampa numero={c.numero} />
                              {[c.telefono, c.cellulare]
                                .filter((t): t is string => Boolean(t))
                                .map((t) => (
                                  <Telefono key={t} numero={t} />
                                ))}
                            </>
                          }
                          comandi={
                            <button className="btn danger" type="button" onClick={() => elimina(c)}>
                              Elimina
                            </button>
                          }
                        />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {elenco.length > quante ? (
          <button type="button" className="btn commesse-altre" onClick={() => setQuante((n) => n + PER_VOLTA)}>
            Mostra altre ({elenco.length - quante})
          </button>
        ) : null}
      </div>
      <Toast message={toast} />
    </div>
  );
}

function Filtro({
  etichetta,
  tutti,
  valore,
  voci,
  onChange,
}: {
  etichetta: string;
  tutti: string;
  valore: string;
  voci: string[];
  onChange: (v: string) => void;
}) {
  // Con una voce sola non c'è niente da filtrare.
  if (voci.length < 2 && !valore) return null;
  return (
    <select aria-label={etichetta} value={valore} onChange={(e) => onChange(e.target.value)}>
      <option value="">{tutti}</option>
      {voci.map((v) => (
        <option key={v} value={v}>
          {v}
        </option>
      ))}
    </select>
  );
}
