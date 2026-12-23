"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { NoleggioRegistro, StatoNoleggio } from "@/lib/registro";
import { addDaysIso, formatDateIt } from "@/lib/dates";
import { matchesQuery } from "@/lib/search-match";
import { IconNoleggio } from "./ReceptionIcons";

interface RegistroClientProps {
  /** Più recenti prima (vedi buildRegistro). */
  noleggi: NoleggioRegistro[];
  oggi: string;
  /** Magazzino o verbali non letti: stato e documenti possono mancare. */
  datiParziali: boolean;
}

type FiltroStato = "" | "in_corso" | "rientrato";

interface Filtri {
  q: string;
  stato: FiltroStato;
  dal: string;
  al: string;
}

type Colonna = "contratto" | "data" | "cliente";

const FILTRI_VUOTI: Filtri = { q: "", stato: "", dal: "", al: "" };
const RIGHE_PER_VOLTA = 50;

const STATO_PILL: Record<StatoNoleggio, { label: string; className: string }> = {
  in_corso: { label: "In corso", className: "noleggiato" },
  rientrato: { label: "Rientrato", className: "disponibile" },
  sconosciuto: { label: "Non noto", className: "archiviato" },
};

function filtriDaUrl(params: URLSearchParams): Filtri {
  const stato = params.get("stato");
  return {
    q: params.get("q") ?? "",
    stato: stato === "in_corso" || stato === "rientrato" ? stato : "",
    dal: params.get("dal") ?? "",
    al: params.get("al") ?? "",
  };
}

function filtriInUrl(f: Filtri): string {
  const params = new URLSearchParams();
  if (f.q.trim()) params.set("q", f.q.trim());
  if (f.stato) params.set("stato", f.stato);
  if (f.dal) params.set("dal", f.dal);
  if (f.al) params.set("al", f.al);
  return params.toString();
}

/** Periodi pronti: le due date si possono sempre ritoccare a mano. */
function periodi(oggi: string): { key: string; label: string; dal: string; al: string }[] {
  const inizioMese = `${oggi.slice(0, 7)}-01`;
  const fineMeseScorso = addDaysIso(inizioMese, -1);
  const anno = Number(oggi.slice(0, 4));
  return [
    { key: "sempre", label: "Tutto il registro", dal: "", al: "" },
    { key: "oggi", label: "Oggi", dal: oggi, al: oggi },
    { key: "7", label: "Ultimi 7 giorni", dal: addDaysIso(oggi, -6), al: oggi },
    { key: "mese", label: "Questo mese", dal: inizioMese, al: oggi },
    { key: "mese-scorso", label: "Mese scorso", dal: `${fineMeseScorso.slice(0, 7)}-01`, al: fineMeseScorso },
    { key: "anno", label: "Quest'anno", dal: `${anno}-01-01`, al: oggi },
    { key: "anno-scorso", label: "Anno scorso", dal: `${anno - 1}-01-01`, al: `${anno - 1}-12-31` },
  ];
}

/** Minuscole e senza accenti: "niccolo" deve trovare "Niccolò". */
function normalizza(testo: string): string {
  return testo.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/’/g, "'");
}

function testoCercabile(n: NoleggioRegistro): string {
  const telefono = n.telefono ?? "";
  return normalizza(
    [
      n.contratto,
      n.codice,
      n.cliente,
      telefono,
      // Il telefono anche tutto attaccato: chi lo cerca non sa se in
      // anagrafica è stato scritto con gli spazi.
      telefono.replace(/\D/g, ""),
      n.categoria,
      n.marca,
      n.modello,
    ]
      .filter(Boolean)
      .join(" ")
  );
}

/** Le parole tollerano un refuso (vedi matchesQuery), i numeri no: "1024"
 * con la stessa tolleranza troverebbe anche i noleggi 1023, 1025, 1124… */
function corrisponde(testo: string, query: string): boolean {
  return query
    .split(/\s+/)
    .filter(Boolean)
    .every((parola) => (/\d/.test(parola) ? testo.includes(parola) : matchesQuery(testo, parola)));
}

function confronta(a: NoleggioRegistro, b: NoleggioRegistro, colonna: Colonna): number {
  if (colonna === "cliente") return (a.cliente ?? "").localeCompare(b.cliente ?? "", "it");
  if (colonna === "contratto") {
    return (a.contratto ?? "").localeCompare(b.contratto ?? "", "it", { numeric: true });
  }
  return a.data.localeCompare(b.data);
}

function durata(giorni: number): string {
  if (giorni === 0) return "in giornata";
  return giorni === 1 ? "1 giorno" : `${giorni} giorni`;
}

function dettaglioStato(n: NoleggioRegistro): string | null {
  if (n.stato === "in_corso") {
    if (n.giorni == null) return null;
    return n.giorni === 0 ? "da oggi" : `da ${durata(n.giorni)}`;
  }
  if (n.stato === "rientrato") {
    if (!n.rientratoIl) return "data non registrata";
    const quando = `il ${formatDateIt(n.rientratoIl)}`;
    return n.giorni == null ? quando : `${quando} · ${durata(n.giorni)}`;
  }
  return "ausilio non più in magazzino";
}

export function RegistroClient({ noleggi, oggi, datiParziali }: RegistroClientProps) {
  const searchParams = useSearchParams();
  const url = searchParams.toString();

  const [filtri, setFiltri] = useState<Filtri>(() => filtriDaUrl(searchParams));
  const [ordine, setOrdine] = useState<{ colonna: Colonna; crescente: boolean }>({
    colonna: "data",
    crescente: false,
  });
  const [righe, setRighe] = useState(RIGHE_PER_VOLTA);

  // I filtri stanno anche nell'indirizzo: aprendo la scheda di un cliente e
  // tornando indietro si ritrova l'elenco com'era. Quando invece è
  // l'indirizzo a cambiare da fuori (link "N. noleggio" dalla scheda
  // cliente, clic su "Registro noleggi" nel menu) sono i filtri a seguirlo.
  const [urlVisto, setUrlVisto] = useState(url);
  const [urlScritto, setUrlScritto] = useState(url);
  if (url !== urlVisto) {
    setUrlVisto(url);
    if (url !== urlScritto) {
      setUrlScritto(url);
      setFiltri(filtriDaUrl(searchParams));
      setRighe(RIGHE_PER_VOLTA);
    }
  }

  const urlFiltri = filtriInUrl(filtri);
  useEffect(() => {
    if (urlFiltri === urlScritto) return;
    // Con un attimo di ritardo: Safari limita quante volte al minuto si può
    // riscrivere l'indirizzo, e una per ogni lettera digitata è troppo.
    const timer = setTimeout(() => {
      setUrlScritto(urlFiltri);
      window.history.replaceState(null, "", urlFiltri ? `?${urlFiltri}` : window.location.pathname);
    }, 300);
    return () => clearTimeout(timer);
  }, [urlFiltri, urlScritto]);

  function aggiorna(parziale: Partial<Filtri>) {
    setFiltri((f) => ({ ...f, ...parziale }));
    setRighe(RIGHE_PER_VOLTA);
  }

  function ordinaPer(colonna: Colonna) {
    setOrdine((o) =>
      // Al primo clic numeri e date partono dai più recenti, i nomi dalla A.
      o.colonna === colonna ? { colonna, crescente: !o.crescente } : { colonna, crescente: colonna === "cliente" }
    );
    setRighe(RIGHE_PER_VOLTA);
  }

  const elencoPeriodi = useMemo(() => periodi(oggi), [oggi]);
  const periodo = elencoPeriodi.find((p) => p.dal === filtri.dal && p.al === filtri.al)?.key ?? "date";
  const dateInvertite = Boolean(filtri.dal && filtri.al && filtri.dal > filtri.al);

  const testi = useMemo(() => new Map(noleggi.map((n) => [n.id, testoCercabile(n)])), [noleggi]);
  const query = useDeferredValue(normalizza(filtri.q.trim()));
  const { dal, al, stato } = filtri;

  // Ricerca e date prima, stato dopo: i conteggi sui pulsanti dello stato
  // devono dire quanti ne resterebbero premendoli.
  const trovati = useMemo(
    () =>
      noleggi.filter(
        (n) =>
          (!dal || n.data >= dal) && (!al || n.data <= al) && (!query || corrisponde(testi.get(n.id) ?? "", query))
      ),
    [noleggi, testi, query, dal, al]
  );

  const conteggi = useMemo(
    () => ({
      "": trovati.length,
      in_corso: trovati.filter((n) => n.stato === "in_corso").length,
      rientrato: trovati.filter((n) => n.stato === "rientrato").length,
    }),
    [trovati]
  );

  const elenco = useMemo(() => {
    const verso = ordine.crescente ? 1 : -1;
    return trovati
      .filter((n) => !stato || n.stato === stato)
      .sort((a, b) => {
        // Chi scrive un numero di noleggio vuole quello: va in cima, prima
        // delle righe che contengono le stesse cifre in un telefono.
        const esatti = Number(b.contratto === query) - Number(a.contratto === query);
        // A parità di valore resta l'ordine del registro, il più recente prima.
        return (query ? esatti : 0) || confronta(a, b, ordine.colonna) * verso;
      });
  }, [trovati, stato, query, ordine]);

  const inCorsoTotali = useMemo(() => noleggi.filter((n) => n.stato === "in_corso").length, [noleggi]);
  const filtriAttivi = urlFiltri !== "";
  const visibili = elenco.slice(0, righe);
  const restanti = elenco.length - visibili.length;

  function intestazione(colonna: Colonna, label: string) {
    const attiva = ordine.colonna === colonna;
    return (
      <th aria-sort={attiva ? (ordine.crescente ? "ascending" : "descending") : "none"}>
        <button type="button" className="registro-ordina" onClick={() => ordinaPer(colonna)}>
          {label}
          <span aria-hidden="true">{attiva ? (ordine.crescente ? "↑" : "↓") : "↕"}</span>
        </button>
      </th>
    );
  }

  return (
    <div className="wrap wide">
      <header className="page-header">
        <div className="page-title-row">
          <span className="page-title-icon">
            <IconNoleggio />
          </span>
          <h1>Registro noleggi</h1>
        </div>
        <p className="sub">
          {noleggi.length === 1 ? "1 noleggio registrato" : `${noleggi.length} noleggi registrati`}
          {inCorsoTotali > 0 ? ` · ${inCorsoTotali} in corso adesso` : ""}
        </p>
      </header>

      {datiParziali ? (
        <div className="banner error" role="status">
          Google Sheets ha risposto solo in parte: stato dei noleggi e documenti firmati potrebbero mancare. Ricarica la
          pagina fra qualche istante.
        </div>
      ) : null}

      {noleggi.length === 0 ? (
        <div className="panel">
          <p className="empty" style={{ margin: 0 }}>
            <b>Nessun noleggio ancora registrato</b>
            Ogni noleggio aperto dal banco comparirà qui da solo, con il suo numero progressivo.
          </p>
        </div>
      ) : (
        <>
          <div className="panel registro-filtri">
            <input
              className="searchbox"
              type="search"
              aria-label="Cerca nel registro"
              placeholder="Numero, cliente, telefono, codice o modello…"
              value={filtri.q}
              onChange={(e) => aggiorna({ q: e.target.value })}
            />
            <div className="registro-filtri-riga">
              <div className="chips" role="group" aria-label="Stato del noleggio">
                {(
                  [
                    ["", "Tutti"],
                    ["in_corso", "In corso"],
                    ["rientrato", "Rientrati"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`chip ${stato === key ? "active" : ""}`}
                    aria-pressed={stato === key}
                    onClick={() => aggiorna({ stato: key })}
                  >
                    {label} <span className="registro-conta">{conteggi[key]}</span>
                  </button>
                ))}
              </div>
              <div className="registro-date">
                <div className="field registro-periodo">
                  <label htmlFor="registro-periodo">Periodo</label>
                  <select
                    id="registro-periodo"
                    value={periodo}
                    onChange={(e) => {
                      const p = elencoPeriodi.find((x) => x.key === e.target.value);
                      if (p) aggiorna({ dal: p.dal, al: p.al });
                    }}
                  >
                    {elencoPeriodi.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                    {periodo === "date" ? <option value="date">Date scelte</option> : null}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="registro-data-dal">Dal</label>
                  <input
                    id="registro-data-dal"
                    type="date"
                    value={filtri.dal}
                    onChange={(e) => aggiorna({ dal: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="registro-data-al">Al</label>
                  <input
                    id="registro-data-al"
                    type="date"
                    value={filtri.al}
                    onChange={(e) => aggiorna({ al: e.target.value })}
                  />
                </div>
              </div>
            </div>
            {dateInvertite ? (
              <p className="registro-avviso" role="alert">
                La data &quot;Dal&quot; viene dopo la data &quot;Al&quot;: così non si trova nessun noleggio.
              </p>
            ) : null}
          </div>

          <div className="registro-esito">
            <p aria-live="polite">
              {elenco.length === 0
                ? "Nessun noleggio trovato"
                : elenco.length === 1
                  ? "1 noleggio"
                  : `${elenco.length} noleggi`}
            </p>
            {filtriAttivi ? (
              <button type="button" className="btn ghost" onClick={() => aggiorna(FILTRI_VUOTI)}>
                Azzera filtri
              </button>
            ) : null}
          </div>

          {elenco.length === 0 ? (
            <div className="panel">
              <p className="empty" style={{ margin: 0 }}>
                <b>Nessun noleggio corrisponde</b>
                Prova con meno parole o allarga il periodo.
              </p>
            </div>
          ) : (
            <div className="panel registro-elenco">
              <table className="admin-table registro-tabella">
                <thead>
                  <tr>
                    {intestazione("contratto", "N.")}
                    {intestazione("data", "Data")}
                    {intestazione("cliente", "Cliente")}
                    <th>Ausilio</th>
                    <th>Stato</th>
                    <th>Documenti firmati</th>
                  </tr>
                </thead>
                <tbody>
                  {visibili.map((n) => {
                    const pill = STATO_PILL[n.stato];
                    const dettaglio = dettaglioStato(n);
                    const modello = [n.marca, n.modello].filter(Boolean).join(" ");
                    return (
                      <tr key={n.id}>
                        <td className="registro-numero">
                          {n.contratto ? (
                            <span className="num-badge">{n.contratto}</span>
                          ) : (
                            <span className="registro-secondario" title="Noleggio senza numero progressivo">
                              s.n.
                            </span>
                          )}
                        </td>
                        <td className="registro-data">{formatDateIt(n.data)}</td>
                        <td className="registro-cliente">
                          {n.cliente ? (
                            <Link href={`/clienti/${encodeURIComponent(n.cliente)}`} prefetch={false}>
                              {n.cliente}
                            </Link>
                          ) : (
                            "Cliente non indicato"
                          )}
                          {n.telefono ? (
                            <a className="registro-secondario" href={`tel:${n.telefono.replace(/[^\d+]/g, "")}`}>
                              {n.telefono}
                            </a>
                          ) : null}
                        </td>
                        <td className="registro-ausilio">
                          <span>
                            {n.inMagazzino ? (
                              <Link href={`/noleggi?q=${encodeURIComponent(n.codice)}`} prefetch={false}>
                                {n.codice}
                              </Link>
                            ) : (
                              n.codice
                            )}
                            {n.categoria ? ` · ${n.categoria}` : ""}
                          </span>
                          {modello ? <span className="registro-secondario">{modello}</span> : null}
                        </td>
                        <td className="registro-stato">
                          <span className={`pill ${pill.className}`}>{pill.label}</span>
                          {dettaglio ? <span className="registro-secondario">{dettaglio}</span> : null}
                        </td>
                        {/* Consegna e restituzione sono due verbali distinti:
                            vanno mostrati entrambi, altrimenti quello di
                            restituzione resterebbe su Drive irraggiungibile. */}
                        <td className="registro-verbali">
                          {n.verbaleConsegna || n.verbaleRestituzione ? (
                            <span className="verbale-links">
                              {n.verbaleConsegna ? (
                                <a href={n.verbaleConsegna} target="_blank" rel="noreferrer">
                                  Contratto ↗
                                </a>
                              ) : null}
                              {n.verbaleRestituzione ? (
                                <a href={n.verbaleRestituzione} target="_blank" rel="noreferrer">
                                  Restituzione ↗
                                </a>
                              ) : null}
                            </span>
                          ) : (
                            <span className="registro-nessuno" aria-label="Nessun documento firmato">
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {restanti > 0 ? (
                <div className="registro-altri">
                  <button type="button" className="btn" onClick={() => setRighe((r) => r + RIGHE_PER_VOLTA)}>
                    Mostra altri {Math.min(restanti, RIGHE_PER_VOLTA)}
                  </button>
                  <span className="registro-secondario">
                    {visibili.length} di {elenco.length}
                  </span>
                </div>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}
