"use client";

import { useMemo, useRef, useState } from "react";
import type { CommessaRecord } from "@/lib/commesse-types";
import { networkErrorMessage } from "@/lib/fetch-json";
import {
  cercaCommesse,
  createCommessaRequest,
  deleteCommessaRequest,
  fmtEuro,
  importoPerCampo,
  parseImporto,
  patchCommessaRequest,
  tipoCommessa,
} from "@/lib/commesse-form";
import { Toast } from "./Toast";
import { useConfirm } from "./ConfirmDialog";
import { CommessaForm, type ClienteSuggerito } from "./CommessaForm";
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

interface CommesseBancoProps {
  initialCommesse: CommessaRecord[];
  /** Numero di scheda arrivato nell'indirizzo (es. da "Da tenere d'occhio"
   * nella home): precompila la ricerca. */
  initialQuery?: string;
  /** Arrivando da "Nuova commessa" nella scheda di un cliente: il modulo si
   * apre subito con il suo nome. */
  initialCliente?: string;
  /** Anagrafica clienti, solo nome e telefono: suggerisce i nomi già noti nel
   * campo Cliente e precompila il telefono se corrisponde esattamente. */
  clienti: ClienteSuggerito[];
  /** Elenco gestito da Impostazioni → Utenti: evita di scrivere a mano il
   * nome di chi ha preso l'ordine ogni volta. */
  operatori: string[];
}

type Vista = "aperte" | "in_lavorazione" | "pronta" | "ritirata";

const VISTE: { key: Vista; label: string; vuota: string }[] = [
  { key: "aperte", label: "Aperte", vuota: "Nessuna commessa aperta: tutto consegnato." },
  { key: "in_lavorazione", label: "Da avvisare", vuota: "Nessun cliente da avvisare." },
  { key: "pronta", label: "Da ritirare", vuota: "Nessuna commessa in attesa di ritiro." },
  { key: "ritirata", label: "Archivio", vuota: "Nessuna commessa ritirata: l'archivio è vuoto." },
];

const inVista = (c: CommessaRecord, vista: Vista) =>
  vista === "aperte" ? c.stato !== "ritirata" : c.stato === vista;

const PER_VOLTA = 30;

/**
 * Le commesse come servono al banco: l'elenco di quelle aperte, il pulsante
 * per aprirne una nuova e i due passaggi che scandiscono la vita di una
 * scheda — il cliente viene avvisato, il cliente ritira.
 *
 * È volutamente una vista diversa da quella dell'amministrazione, non la
 * stessa con qualche pezzo nascosto: al banco si lavora in piedi con un
 * cliente davanti, e la vista completa — tutti i campi, le note di
 * chiusura, l'esito del controllo finale, i filtri — è roba da scrivania,
 * che qui non serve e rallenta. Chi ha bisogno di correggere tutto trova
 * ogni campo in Amministrazione → Commesse, sugli stessi dati.
 */
export function CommesseBanco({ initialCommesse, initialQuery, initialCliente, clienti, operatori }: CommesseBancoProps) {
  const confirmAction = useConfirm();
  const { commesse, aggiorna, salvataggioIniziato, toast, showToast } = useCommesse(initialCommesse);
  const [query, setQuery] = useState(initialQuery ?? "");
  const [vista, setVista] = useState<Vista>(() => {
    // Un link diretto a una scheda già ritirata parte dall'archivio, invece
    // di mostrare un elenco vuoto per una scheda che esiste.
    const trovate = initialQuery?.trim() ? cercaCommesse(initialCommesse, initialQuery) : [];
    return trovate.length > 0 && trovate.every((c) => c.stato === "ritirata") ? "ritirata" : "aperte";
  });
  const [quante, setQuante] = useState(PER_VOLTA);
  const [creating, setCreating] = useState(Boolean(initialCliente?.trim()));
  const [clienteNuova, setClienteNuova] = useState(initialCliente);
  const [creata, setCreata] = useState<AppenaCreata | null>(null);
  /** Il pannello aperto sotto una scheda: una alla volta. */
  const [pannello, setPannello] = useState<{ numero: string; tipo: "consegna" | "modifica" } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const modificato = useRef(false);

  const cercate = useMemo(() => cercaCommesse(commesse, query), [commesse, query]);
  const elenco = cercate.filter((c) => inVista(c, vista));
  const altrove = cercate.length - elenco.length;

  /** Prima di chiudere un modulo con qualcosa di scritto si chiede: un
   * tocco sbagliato non deve buttare via l'ordine appena preso. */
  async function siPuoChiudere(): Promise<boolean> {
    if (!modificato.current) return true;
    const ok = await confirmAction({
      title: "Lasciare senza salvare?",
      description: "Quello che hai scritto in questa scheda andrà perso.",
      confirmLabel: "Non salvare",
      tone: "danger",
    });
    if (ok) modificato.current = false;
    return ok;
  }

  async function apriNuova() {
    if (!(await siPuoChiudere())) return;
    setPannello(null);
    setCreata(null);
    setClienteNuova(undefined);
    setCreating((v) => !v);
  }

  async function apriPannello(prossimo: typeof pannello) {
    if (!(await siPuoChiudere())) return;
    if (prossimo) setCreating(false);
    setPannello(prossimo);
  }

  function cambiaVista(v: Vista) {
    setVista(v);
    setQuante(PER_VOLTA);
  }

  async function salva(numero: string, campi: Record<string, unknown>, message: string) {
    setBusy(numero);
    salvataggioIniziato();
    try {
      aggiorna((await patchCommessaRequest(numero, campi)).commesse);
      showToast(message);
    } finally {
      setBusy(null);
    }
  }

  async function avvisato(c: CommessaRecord) {
    if (busy) return;
    try {
      await salva(c.numero, { stato: "pronta" }, `Commessa n. ${c.numero}: cliente avvisato`);
    } catch (err) {
      showToast(networkErrorMessage(err));
    }
  }

  async function crea(dati: Record<string, unknown>) {
    salvataggioIniziato();
    const body = await createCommessaRequest(dati);
    aggiorna(body.commesse);
    modificato.current = false;
    setCreating(false);
    setQuery("");
    cambiaVista("aperte");
    setClienteNuova(undefined);
    setCreata({ ...body.commessa, giaPresente: Boolean(body.giaPresente) });
    window.scrollTo({ top: 0 });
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
    setBusy(c.numero);
    salvataggioIniziato();
    try {
      aggiorna((await deleteCommessaRequest(c.numero)).commesse);
      modificato.current = false;
      setPannello(null);
      setCreata((x) => (x?.numero === c.numero ? null : x));
      showToast(`Commessa n. ${c.numero} eliminata`);
    } catch (err) {
      showToast(networkErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="wrap commesse">
      <div className="page-header with-action">
        <div className="page-header-text">
          <h1>Commesse</h1>
          <p className="sub">Ordini e riparazioni: chi avvisare, cosa consegnare.</p>
        </div>
        {creating ? null : (
          <button className="btn primary" type="button" onClick={apriNuova}>
            + Nuova commessa
          </button>
        )}
      </div>

      {creata ? <AvvisoCreata creata={creata} onChiudi={() => setCreata(null)} /> : null}

      {creating ? (
        <section className="panel" aria-label="Nuova commessa">
          <h2>Nuova commessa</h2>
          <CommessaForm
            commessa={null}
            clienteIniziale={clienteNuova}
            clienti={clienti}
            operatori={operatori}
            onSalva={crea}
            onAnnulla={apriNuova}
            onModificato={(m) => {
              modificato.current = m;
            }}
          />
        </section>
      ) : null}

      <div className="panel commesse-elenco">
        <input
          className="searchbox"
          type="search"
          aria-label="Cerca una commessa"
          placeholder="Numero, cliente, telefono o articolo…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setQuante(PER_VOLTA);
          }}
        />
        <div className="commesse-viste" role="group" aria-label="Quali commesse mostrare">
          {VISTE.map((v) => (
            <button key={v.key} type="button" aria-pressed={vista === v.key} onClick={() => cambiaVista(v.key)}>
              {v.label} <b>{cercate.filter((c) => inVista(c, v.key)).length}</b>
            </button>
          ))}
        </div>

        {elenco.length === 0 ? (
          <div className="commesse-vuoto">
            {commesse.length === 0 ? (
              <p>Nessuna commessa ancora registrata. La prima si crea con «Nuova commessa».</p>
            ) : query.trim() ? (
              <>
                <p>
                  {altrove > 0
                    ? `Qui non c'è niente per «${query.trim()}», ma altrove ${altrove === 1 ? "c'è una commessa" : `ci sono ${altrove} commesse`}.`
                    : `Nessuna commessa corrisponde a «${query.trim()}».`}
                </p>
                {altrove > 0 ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => cambiaVista(cercate.some((c) => c.stato !== "ritirata") ? "aperte" : "ritirata")}
                  >
                    {cercate.some((c) => c.stato !== "ritirata") ? "Vedi fra le aperte" : "Vedi in archivio"}
                  </button>
                ) : (
                  <button type="button" className="btn" onClick={() => setQuery("")}>
                    Cancella la ricerca
                  </button>
                )}
              </>
            ) : (
              <p>{VISTE.find((v) => v.key === vista)?.vuota}</p>
            )}
          </div>
        ) : (
          <ul className="commesse-schede">
            {elenco.slice(0, quante).map((c) => (
              <SchedaBanco
                key={c.numero}
                commessa={c}
                nuova={creata?.numero === c.numero}
                occupata={busy === c.numero}
                pannello={pannello?.numero === c.numero ? pannello.tipo : null}
                onAvvisato={() => avvisato(c)}
                onPannello={(tipo) => void apriPannello(tipo ? { numero: c.numero, tipo } : null)}
              >
                {pannello?.numero !== c.numero ? null : pannello.tipo === "consegna" ? (
                  <ConsegnaForm
                    commessa={c}
                    onAnnulla={() => setPannello(null)}
                    onConferma={async (saldo) => {
                      await salva(
                        c.numero,
                        { stato: "ritirata", saldo },
                        `Commessa n. ${c.numero} consegnata: ora è in archivio`
                      );
                      setPannello(null);
                    }}
                  />
                ) : (
                  <CommessaForm
                    commessa={c}
                    clienti={clienti}
                    operatori={operatori}
                    onAnnulla={() => void apriPannello(null)}
                    onModificato={(m) => {
                      modificato.current = m;
                    }}
                    onSalva={async (dati) => {
                      const { stato } = dati as { stato?: CommessaRecord["stato"] };
                      await salva(
                        c.numero,
                        dati,
                        stato === "in_lavorazione"
                          ? `Commessa n. ${c.numero} riportata a Ordinata`
                          : stato === "pronta"
                            ? `Commessa n. ${c.numero} riportata ad Avvisata`
                            : `Commessa n. ${c.numero} aggiornata`
                      );
                      modificato.current = false;
                      setPannello(null);
                    }}
                    passi={
                      c.stato === "ritirata"
                        ? [{ label: "Segnata per sbaglio? Riporta ad Avvisata", stato: "pronta", className: "btn-link commesse-indietro" }]
                        : c.stato === "pronta"
                          ? [{ label: "Segnata per sbaglio? Riporta a Ordinata", stato: "in_lavorazione", className: "btn-link commesse-indietro" }]
                          : []
                    }
                    comandi={
                      <button className="btn danger" type="button" onClick={() => elimina(c)}>
                        Elimina
                      </button>
                    }
                  />
                )}
              </SchedaBanco>
            ))}
          </ul>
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

function SchedaBanco({
  commessa: c,
  nuova,
  occupata,
  pannello,
  onAvvisato,
  onPannello,
  children,
}: {
  commessa: CommessaRecord;
  nuova: boolean;
  occupata: boolean;
  pannello: "consegna" | "modifica" | null;
  onAvvisato: () => void;
  onPannello: (tipo: "consegna" | "modifica" | null) => void;
  children: React.ReactNode;
}) {
  const numeri = [c.telefono, c.cellulare].filter((t): t is string => Boolean(t));
  const dettagli = [tipoCommessa(c), c.fornitore ? `da ${c.fornitore}` : null, c.operatore].filter(Boolean);
  return (
    <li className={`commesse-scheda ${nuova ? "nuova" : ""} ${pannello ? "aperta" : ""}`} aria-busy={occupata}>
      <div className="commesse-scheda-testa">
        <span className="commesse-num">n. {c.numero}</span>
        <StatoCommessa commessa={c} />
        {c.saldo != null ? (
          <span className="commesse-prezzo">
            <small>{c.stato === "ritirata" ? "saldato" : "da saldare"}</small> {fmtEuro(c.saldo)}
          </span>
        ) : null}
      </div>
      <h2 className="commesse-cliente">{c.cliente}</h2>
      {c.richiesteParticolari ? <p className="commesse-cosa">{c.richiesteParticolari}</p> : null}
      <p className="commesse-info">
        {[quandoCommessa(c), ...dettagli].filter(Boolean).join(" · ")}
      </p>
      {numeri.length ? (
        <p className="commesse-numeri">
          {numeri.map((n) => (
            <Telefono key={n} numero={n} />
          ))}
        </p>
      ) : null}

      {pannello ? null : (
        <div className="commesse-scheda-azioni">
          {/* Un solo pulsante pieno per scheda: il prossimo passo. */}
          {c.stato === "in_lavorazione" ? (
            <>
              <button className="btn primary" type="button" disabled={occupata} onClick={onAvvisato}>
                {occupata ? "Salvataggio…" : "Avvisato cliente"}
              </button>
              <button className="btn" type="button" disabled={occupata} onClick={() => onPannello("consegna")}>
                Consegna
              </button>
            </>
          ) : c.stato === "pronta" ? (
            <button className="btn primary" type="button" disabled={occupata} onClick={() => onPannello("consegna")}>
              Consegna al cliente
            </button>
          ) : null}
          <LinkStampa numero={c.numero} />
          <button className="btn" type="button" disabled={occupata} onClick={() => onPannello("modifica")}>
            Modifica
          </button>
        </div>
      )}
      {children ? <div className="commesse-pannello">{children}</div> : null}
    </li>
  );
}

function ConsegnaForm({
  commessa: c,
  onConferma,
  onAnnulla,
}: {
  commessa: CommessaRecord;
  onConferma: (saldo: number | null) => Promise<void>;
  onAnnulla: () => void;
}) {
  const [saldo, setSaldo] = useState(importoPerCampo(c.saldo));
  const [errore, setErrore] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const inInvio = useRef(false);
  const id = `consegna-${c.numero}`;

  async function conferma(e: React.FormEvent) {
    e.preventDefault();
    if (inInvio.current) return;
    const importo = parseImporto(saldo);
    if (importo === "errore") {
      setErrore("Importo non valido: scrivi ad esempio 120,50");
      return;
    }
    // Il campo svuotato cancellerebbe il prezzo dalla scheda, e con lui i
    // punti del cliente: se un prezzo c'era, va detto quanto si è incassato.
    if (importo === null && c.saldo) {
      setErrore(`Scrivi quanto hai incassato (erano ${fmtEuro(c.saldo)}), oppure 0 se non ha pagato`);
      return;
    }
    inInvio.current = true;
    setErrore(null);
    setSalvando(true);
    try {
      await onConferma(importo);
    } catch (err) {
      setErrore(networkErrorMessage(err));
      setSalvando(false);
    } finally {
      inInvio.current = false;
    }
  }

  return (
    <form className="commesse-consegna" onSubmit={conferma} noValidate>
      <div className="field">
        <label htmlFor={id}>Saldo incassato</label>
        <div className="field-euro">
          <span className="field-euro-sign" aria-hidden="true">
            €
          </span>
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            value={saldo}
            disabled={salvando}
            aria-invalid={errore ? true : undefined}
            aria-describedby={errore ? `${id}-errore` : undefined}
            onChange={(e) => {
              setSaldo(e.target.value);
              setErrore(null);
            }}
            onFocus={(e) => e.target.select()}
            autoFocus
          />
        </div>
      </div>
      <button className="btn primary" type="submit" disabled={salvando}>
        {salvando ? "Salvataggio…" : "Conferma consegna"}
      </button>
      <button className="btn ghost" type="button" disabled={salvando} onClick={onAnnulla}>
        Annulla
      </button>
      {errore ? (
        <p className="commesse-errore" id={`${id}-errore`} role="alert">
          {errore}
        </p>
      ) : c.stato === "in_lavorazione" ? (
        <p className="hint">Il cliente non risulta ancora avvisato: confermando, la commessa passa direttamente a Ritirata.</p>
      ) : null}
    </form>
  );
}
