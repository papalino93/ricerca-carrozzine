"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FASCICOLO_STATO_LABEL } from "@/lib/fascicoli-types";
import {
  cercaNeiCampi,
  fmtGiorno,
  isDaCompletare,
  ordinaPerPertinenza,
  stessoCliente,
  type ClienteRiga,
  type FascicoloRiga,
} from "@/lib/fascicoli-elenco";
import { frecceNeiRisultati } from "@/lib/frecce-risultati";
import { CODICE_FISCALE_LUNGHEZZA, codiceFiscaleAvviso } from "@/lib/codice-fiscale";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { IconCerca } from "./ReceptionIcons";
import { AutocompleteInput } from "./AutocompleteInput";
import { FascicoliErroreLettura } from "./FascicoliErroreLettura";

interface CommessaOpzione {
  numero: string;
  cliente: string;
  data: string;
  ritirata: boolean;
}

interface FascicoloNuovoClientProps {
  clients: ClienteRiga[];
  /** Anagrafica non leggibile: non si può sapere se il cliente c'è già. */
  erroreClienti: boolean;
  fascicoli: FascicoloRiga[];
  commesse: CommessaOpzione[];
  operatori: string[];
  /** Precompila la ricerca e seleziona subito il cliente se il nome
   * corrisponde esattamente (duplicazione intelligente: recupera solo il
   * cliente, MAI contenuti clinici, che nel nostro modello vivono comunque
   * solo nella fascicolazione, mai in anagrafica). */
  initialClienteNome?: string;
}

// Operatrice che apre quasi tutte le fascicolazioni: precompilata ma
// modificabile, evita di doverla scegliere ogni volta.
const OPERATORE_PREDEFINITO = "Claudia Amulfi";
const TIPO_PREDEFINITO = "Plantari su misura";
const MAX_RISULTATI = 8;

const CLIENTE_VUOTO = {
  nome: "",
  codiceFiscale: "",
  dataNascita: "",
  luogoNascita: "",
  indirizzo: "",
  cap: "",
  localita: "",
  provincia: "",
  telefono: "",
  cellulare: "",
  email: "",
};

/** Quello che si è appena cercato senza trovarlo finisce già nel campo
 * giusto della scheda nuovo cliente, invece di doverlo riscrivere. */
function clienteDaRicerca(query: string): typeof CLIENTE_VUOTO {
  const q = query.trim().replace(/\s+/g, " ");
  if (/^[a-z0-9]{16}$/i.test(q) && /\d/.test(q)) return { ...CLIENTE_VUOTO, codiceFiscale: q.toUpperCase() };
  if (/^\+?[\d\s]{5,}$/.test(q)) return { ...CLIENTE_VUOTO, cellulare: q };
  return { ...CLIENTE_VUOTO, nome: /\d/.test(q) ? "" : q };
}

export function FascicoloNuovoClient({
  clients,
  erroreClienti,
  fascicoli,
  commesse,
  operatori,
  initialClienteNome = "",
}: FascicoloNuovoClientProps) {
  const router = useRouter();
  const [query, setQuery] = useState(initialClienteNome);
  const [selected, setSelected] = useState<ClienteRiga | null>(
    () => clients.find((c) => initialClienteNome && stessoCliente(c.nome, initialClienteNome)) ?? null
  );
  const [creatingNew, setCreatingNew] = useState(false);
  const [newClient, setNewClient] = useState(CLIENTE_VUOTO);
  const [tipoDispositivo, setTipoDispositivo] = useState(TIPO_PREDEFINITO);
  const [operatore, setOperatore] = useState(OPERATORE_PREDEFINITO);
  const [commessa, setCommessa] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Lo stato "submitting" disabilita il pulsante solo al disegno successivo:
  // due tocchi ravvicinati facevano in tempo a creare due fascicolazioni.
  const invioInCorso = useRef(false);

  const operatoriOpzioni = useMemo(() => {
    const nomi = [...operatori];
    for (const o of [OPERATORE_PREDEFINITO, ...fascicoli.map((f) => f.operatore)]) {
      if (o && !nomi.some((n) => stessoCliente(n, o))) nomi.push(o);
    }
    return nomi.sort((a, b) => a.localeCompare(b, "it"));
  }, [operatori, fascicoli]);

  const risultati = useMemo(() => {
    if (!query.trim()) return [];
    return ordinaPerPertinenza(
      clients.filter((c) => cercaNeiCampi([c.nome, c.codiceFiscale, c.telefono, c.cellulare], query)),
      query,
      (c) => c.nome
    );
  }, [clients, query]);

  const precedenti = useMemo(
    () => (selected ? fascicoli.filter((f) => stessoCliente(f.clienteNome, selected.nome)) : []),
    [fascicoli, selected]
  );
  const precedentiAperte = precedenti.filter(isDaCompletare);

  // Il server rifiuta un nome già presente: dirlo mentre si scrive, con il
  // modo di usare la scheda che c'è già, invece che dopo aver compilato tutto.
  const giaInAnagrafica = useMemo(() => {
    if (!creatingNew) return null;
    const cf = newClient.codiceFiscale.trim();
    return (
      clients.find((c) => newClient.nome.trim() && stessoCliente(c.nome, newClient.nome)) ??
      clients.find((c) => cf.length === CODICE_FISCALE_LUNGHEZZA && c.codiceFiscale?.trim().toUpperCase() === cf) ??
      null
    );
  }, [creatingNew, newClient.nome, newClient.codiceFiscale, clients]);

  const nomeCliente = creatingNew ? newClient.nome : (selected?.nome ?? "");
  const commesseCliente = commesse.filter((c) => !c.ritirata && nomeCliente && stessoCliente(c.cliente, nomeCliente));
  const commessaScelta = commessa.trim() ? commesse.find((c) => c.numero === commessa.trim()) : undefined;
  const avvisoCommessa = !commessa.trim()
    ? null
    : !commessaScelta
      ? "Questo numero non c'è in Commesse: controlla che sia giusto."
      : nomeCliente && !stessoCliente(commessaScelta.cliente, nomeCliente)
        ? `Attenzione: questa commessa è di ${commessaScelta.cliente}.`
        : null;

  function scegliCliente(c: ClienteRiga) {
    setSelected(c);
    setCreatingNew(false);
    setError(null);
  }

  function apriNuovoCliente() {
    setNewClient(clienteDaRicerca(query));
    setCreatingNew(true);
    setError(null);
  }

  async function creaFascicolo(clienteNome: string, clienteCF: string | null) {
    const res = await fetch("/api/fascicoli", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clienteNome,
        clienteCF,
        commessa: commessa.trim() || null,
        tipoDispositivo: tipoDispositivo.trim() || TIPO_PREDEFINITO,
        operatore: operatore.trim() || null,
      }),
    });
    const body = await readJson(res);
    if (!res.ok) throw new Error(body.error || "Errore nella creazione della fascicolazione");
    router.push(`/admin/fascicoli/${encodeURIComponent(body.fascicolo.numero)}`);
  }

  async function invia(operazione: () => Promise<void>) {
    if (invioInCorso.current) return;
    invioInCorso.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await operazione();
      // Se è andata bene si resta "in corso" finché non si apre la
      // fascicolazione: riabilitare il pulsante inviterebbe a ripremerlo.
    } catch (err) {
      setError(networkErrorMessage(err));
      setSubmitting(false);
      invioInCorso.current = false;
      window.scrollTo({ top: 0 });
    }
  }

  function handleUsaEsistente(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    void invia(() => creaFascicolo(selected.nome, selected.codiceFiscale));
  }

  function handleCreaNuovoCliente(e: React.FormEvent) {
    e.preventDefault();
    if (!newClient.nome.trim()) {
      setError("Scrivi nome e cognome del cliente.");
      return;
    }
    void invia(async () => {
      const res = await fetch("/api/clienti", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...Object.fromEntries(Object.entries(newClient).map(([k, v]) => [k, v.trim() || null])),
          nome: newClient.nome.trim().replace(/\s+/g, " "),
        }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Errore nella creazione del cliente");
      const creato: ClienteRiga = body.client;
      try {
        await creaFascicolo(creato.nome, creato.codiceFiscale);
      } catch (err) {
        // Il cliente ormai c'è: riprovare da questa scheda darebbe solo
        // "esiste già in anagrafica". Si passa a lui come cliente scelto,
        // così il prossimo tentativo crea soltanto la fascicolazione.
        setSelected(creato);
        setCreatingNew(false);
        throw new Error(
          `${creato.nome} è stato salvato in anagrafica, ma la fascicolazione no (${networkErrorMessage(err)}). Premi di nuovo «Crea fascicolazione».`
        );
      }
    });
  }

  function campoCliente(
    chiave: keyof typeof CLIENTE_VUOTO,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {}
  ) {
    const id = `nuovo-cliente-${chiave}`;
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          autoComplete="off"
          value={newClient[chiave]}
          onChange={(e) => setNewClient({ ...newClient, [chiave]: e.target.value })}
          {...props}
        />
      </div>
    );
  }

  const datiFascicolazione = (
    <section className="panel">
      <h2>Dati della fascicolazione</h2>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="fasc-operatore">Operatore</label>
          <select id="fasc-operatore" value={operatore} onChange={(e) => setOperatore(e.target.value)}>
            <option value="">Nessuno</option>
            {operatoriOpzioni.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="fasc-tipo">Tipo dispositivo</label>
          <input
            id="fasc-tipo"
            autoComplete="off"
            value={tipoDispositivo}
            onChange={(e) => setTipoDispositivo(e.target.value)}
          />
        </div>
        <div className="field fasc-largo">
          <label htmlFor="fasc-commessa">Commessa collegata (facoltativa)</label>
          {commesseCliente.length > 0 ? (
            <div className="chips fasc-commesse" role="group" aria-label={`Commesse aperte di ${nomeCliente}`}>
              {commesseCliente.slice(0, 6).map((c) => {
                const attiva = commessa.trim() === c.numero;
                return (
                  <button
                    key={c.numero}
                    type="button"
                    className={`chip ${attiva ? "active" : ""}`}
                    aria-pressed={attiva}
                    onClick={() => setCommessa(attiva ? "" : c.numero)}
                  >
                    N° {c.numero}
                    {c.data ? ` del ${fmtGiorno(c.data)}` : ""}
                  </button>
                );
              })}
            </div>
          ) : null}
          <AutocompleteInput
            id="fasc-commessa"
            value={commessa}
            onChange={setCommessa}
            options={commesse.map((cm) => ({ value: cm.numero, sublabel: cm.cliente }))}
            placeholder="Numero o cliente, se già aperta in Commesse"
          />
          {avvisoCommessa ? <p className="fasc-avviso">{avvisoCommessa}</p> : null}
        </div>
      </div>
    </section>
  );

  return (
    <div className="wrap">
      <header className="page-header">
        <div className="page-header-text">
          <Link href="/admin/fascicoli" className="fasc-indietro">
            ← Fascicolazioni Plantari
          </Link>
          <h1>Nuova fascicolazione</h1>
          <p className="sub">
            {selected && !creatingNew
              ? "Controlla i dati e crea: anamnesi, esame e prescrizione si compilano subito dopo."
              : creatingNew
                ? "Basta il nome: il resto si può completare anche dopo."
                : "Cerca prima il cliente: evita di creare doppioni in anagrafica."}
          </p>
        </div>
      </header>

      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}
      {erroreClienti ? (
        <FascicoliErroreLettura>
          Non riesco a leggere l&apos;anagrafica clienti. Aspetta a creare un cliente nuovo: potrebbe esserci già.
        </FascicoliErroreLettura>
      ) : null}

      {!creatingNew && selected ? (
        <form onSubmit={handleUsaEsistente}>
          <section className="panel">
            <div className="fasc-cliente">
              <div className="fasc-riga-testo">
                <span className="fasc-gruppo">Cliente</span>
                <strong>{selected.nome}</strong>
                <span className="fasc-riga-meta">
                  {[
                    selected.codiceFiscale ? `CF ${selected.codiceFiscale}` : "Codice fiscale non inserito",
                    selected.cellulare || selected.telefono,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              <button
                type="button"
                className="btn"
                disabled={submitting}
                onClick={() => {
                  setSelected(null);
                  setQuery("");
                  setCommessa("");
                  setError(null);
                }}
              >
                Cambia cliente
              </button>
            </div>
            {precedenti.length > 0 ? (
              <div className={`fasc-precedenti ${precedentiAperte.length > 0 ? "attenzione" : ""}`}>
                <p>
                  {precedentiAperte.length > 0
                    ? "Ha già una fascicolazione da completare: se è la stessa pratica, aprila invece di crearne un'altra."
                    : precedenti.length === 1
                      ? "Ha già una fascicolazione."
                      : `Ha già ${precedenti.length} fascicolazioni.`}
                </p>
                <ul>
                  {[...precedentiAperte, ...precedenti.filter((f) => !isDaCompletare(f))].slice(0, 4).map((f) => (
                    <li key={f.numero}>
                      <Link href={`/admin/fascicoli/${encodeURIComponent(f.numero)}`}>{f.numero}</Link>
                      <span className="fasc-riga-meta">{fmtGiorno(f.dataCreazione)}</span>
                      <span className={`pill fascicolo-${f.stato}`}>{FASCICOLO_STATO_LABEL[f.stato]}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
          {datiFascicolazione}
          <div className="fasc-invio">
            <button type="submit" className="btn primary" disabled={submitting}>
              {submitting ? "Creazione in corso…" : "Crea fascicolazione"}
            </button>
          </div>
        </form>
      ) : !creatingNew ? (
        <section className="panel" onKeyDown={frecceNeiRisultati}>
          <h2>
            <label htmlFor="fasc-cerca-cliente">
              <span className="btn-icon"><IconCerca /></span>Cerca cliente
            </label>
          </h2>
          <input
            id="fasc-cerca-cliente"
            type="search"
            className="searchbox"
            autoComplete="off"
            placeholder="Nome, codice fiscale o telefono…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />

          {query.trim() ? (
            <p className={risultati.length === 0 ? "fasc-vuoto" : "sr-only"} role="status">
              {risultati.length === 0
                ? `Nessun cliente per «${query.trim()}».`
                : `${risultati.length} clienti trovati`}
            </p>
          ) : null}
          {risultati.length > 0 ? (
            <ul className="search-result-list">
              {risultati.slice(0, MAX_RISULTATI).map((c) => {
                const n = fascicoli.filter((f) => stessoCliente(f.clienteNome, c.nome)).length;
                return (
                  <li key={c.nome}>
                    {/* Un solo click: seleziona E fa avanzare subito ai dati
                        della fascicolazione. */}
                    <button
                      type="button"
                      className="search-result-item fasc-riga"
                      data-risultato
                      onClick={() => scegliCliente(c)}
                    >
                      <span className="fasc-riga-testo">
                        <strong>{c.nome}</strong>
                        <span className="fasc-riga-meta">
                          {[c.codiceFiscale && `CF ${c.codiceFiscale}`, c.cellulare || c.telefono]
                            .filter(Boolean)
                            .join(" · ") || "In anagrafica"}
                        </span>
                      </span>
                      {n > 0 ? (
                        <span className="fasc-riga-meta">{n === 1 ? "1 fascicolazione" : `${n} fascicolazioni`}</span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {risultati.length > MAX_RISULTATI ? (
            <p className="hint">Altri {risultati.length - MAX_RISULTATI} clienti: scrivi qualche lettera in più.</p>
          ) : null}

          <div className="fasc-nuovo-cliente">
            {query.trim() && risultati.length > 0 ? <span className="hint">Non è tra questi?</span> : null}
            <button type="button" className="btn" onClick={apriNuovoCliente}>
              + Crea nuovo cliente
            </button>
          </div>
        </section>
      ) : (
        <form onSubmit={handleCreaNuovoCliente}>
          <section className="panel">
            <div className="fasc-panel-head">
              <h2>Nuovo cliente</h2>
              <button
                type="button"
                className="btn-link"
                disabled={submitting}
                onClick={() => {
                  setCreatingNew(false);
                  setError(null);
                }}
              >
                ← Torna alla ricerca
              </button>
            </div>
            <div className="form-grid">
              {campoCliente("nome", "Nome e cognome *", { required: true, autoFocus: !newClient.nome })}
              <div className="field">
                <label htmlFor="nuovo-cliente-cf">Codice fiscale</label>
                <input
                  id="nuovo-cliente-cf"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={newClient.codiceFiscale}
                  onChange={(e) =>
                    // Spazi tolti prima di tagliare: un CF incollato a
                    // gruppi ("RSS MRA 50A01…") perdeva le ultime lettere.
                    setNewClient({
                      ...newClient,
                      codiceFiscale: e.target.value.toUpperCase().replace(/\s/g, "").slice(0, CODICE_FISCALE_LUNGHEZZA),
                    })
                  }
                />
                {codiceFiscaleAvviso(newClient.codiceFiscale) ? (
                  <p className="hint">{codiceFiscaleAvviso(newClient.codiceFiscale)}</p>
                ) : null}
              </div>
              {campoCliente("cellulare", "Cellulare", { type: "tel" })}
              {campoCliente("dataNascita", "Data di nascita", { type: "date" })}
            </div>

            {giaInAnagrafica ? (
              <div className="fasc-precedenti attenzione" role="status">
                <p>
                  <strong>{giaInAnagrafica.nome}</strong>
                  {giaInAnagrafica.codiceFiscale ? ` (CF ${giaInAnagrafica.codiceFiscale})` : ""} è già in anagrafica. Se è
                  un&apos;altra persona con lo stesso nome, aggiungi qualcosa che la distingua (es. l&apos;anno di nascita).
                </p>
                <button type="button" className="btn" onClick={() => scegliCliente(giaInAnagrafica)}>
                  Usa questo cliente
                </button>
              </div>
            ) : null}

            <details className="fasc-dettagli">
              <summary>Indirizzo, email e altri dati</summary>
              <div className="form-grid">
                {campoCliente("luogoNascita", "Luogo di nascita")}
                {campoCliente("indirizzo", "Indirizzo")}
                {campoCliente("cap", "CAP", { inputMode: "numeric", maxLength: 5 })}
                {campoCliente("localita", "Comune")}
                {campoCliente("provincia", "Provincia")}
                {campoCliente("telefono", "Telefono fisso", { type: "tel" })}
                {campoCliente("email", "Email", { type: "email" })}
              </div>
            </details>
          </section>
          {datiFascicolazione}
          <div className="fasc-invio">
            <button type="submit" className="btn primary" disabled={submitting}>
              {submitting ? "Creazione in corso…" : "Crea cliente e fascicolazione"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
