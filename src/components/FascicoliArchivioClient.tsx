"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FASCICOLO_STATO_LABEL, FASCICOLO_STATO_OPTIONS, type FascicoloStato } from "@/lib/fascicoli-types";
import {
  annoLocale,
  cercaNeiCampi,
  fmtGiorno,
  giornoLocale,
  statiDaParametro,
  type FascicoloRiga,
} from "@/lib/fascicoli-elenco";
import { FascicoliErroreLettura } from "./FascicoliErroreLettura";

interface FascicoliArchivioClientProps {
  fascicoli: FascicoloRiga[];
  errore: boolean;
}

type Colonna = "cliente" | "numero" | "creazione" | "modifica" | "stato" | "operatore";

const ORDINE_STATI = FASCICOLO_STATO_OPTIONS.map((o) => o.key);
const ORDINE_PREDEFINITO = "creazione-desc";
const PER_PAGINA = 50;

const CONFRONTI: Record<Colonna, (a: FascicoloRiga, b: FascicoloRiga) => number> = {
  cliente: (a, b) => a.clienteNome.localeCompare(b.clienteNome, "it", { sensitivity: "base" }),
  numero: (a, b) => a.numero.localeCompare(b.numero, "it", { numeric: true }),
  creazione: (a, b) => a.dataCreazione.localeCompare(b.dataCreazione),
  modifica: (a, b) => a.ultimaModifica.localeCompare(b.ultimaModifica),
  stato: (a, b) => ORDINE_STATI.indexOf(a.stato) - ORDINE_STATI.indexOf(b.stato),
  operatore: (a, b) => (a.operatore ?? "").localeCompare(b.operatore ?? "", "it", { sensitivity: "base" }),
};

const COLONNE: { key: Colonna; label: string }[] = [
  { key: "cliente", label: "Cliente" },
  { key: "numero", label: "Numero" },
  { key: "creazione", label: "Creata" },
  { key: "modifica", label: "Ultima modifica" },
  { key: "stato", label: "Stato" },
  { key: "operatore", label: "Operatore" },
];

const ORDINAMENTI = [
  { value: "creazione-desc", label: "Create più di recente" },
  { value: "creazione-asc", label: "Create da più tempo" },
  { value: "modifica-desc", label: "Modificate più di recente" },
  { value: "modifica-asc", label: "Ferme da più tempo" },
  { value: "cliente-asc", label: "Cliente A → Z" },
  { value: "stato-asc", label: "Stato" },
];

function leggiOrdine(valore: string): { colonna: Colonna; verso: "asc" | "desc" } {
  const [colonna, verso] = valore.split("-");
  return colonna in CONFRONTI && (verso === "asc" || verso === "desc")
    ? { colonna: colonna as Colonna, verso }
    : { colonna: "creazione", verso: "desc" };
}

interface Filtri {
  q: string;
  stati: FascicoloStato[];
  anno: string;
  pratica: "" | "asl" | "privati";
  operatore: string;
  dal: string;
  al: string;
}

const NESSUN_FILTRO: Filtri = { q: "", stati: [], anno: "", pratica: "", operatore: "", dal: "", al: "" };

function filtriDaUrl(p: { get(k: string): string | null }): Filtri {
  const data = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  const anno = p.get("anno") ?? "";
  const pratica = p.get("pratica");
  return {
    q: p.get("q") ?? "",
    stati: statiDaParametro(p.get("stato")),
    anno: /^\d{4}$/.test(anno) ? anno : "",
    pratica: pratica === "asl" || pratica === "privati" ? pratica : "",
    operatore: p.get("operatore") ?? "",
    dal: data(p.get("dal")),
    al: data(p.get("al")),
  };
}

function urlDaFiltri(f: Filtri, ordine: string): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.stati.length > 0) p.set("stato", f.stati.join(","));
  if (f.anno) p.set("anno", f.anno);
  if (f.pratica) p.set("pratica", f.pratica);
  if (f.operatore) p.set("operatore", f.operatore);
  if (f.dal) p.set("dal", f.dal);
  if (f.al) p.set("al", f.al);
  if (ordine !== ORDINE_PREDEFINITO) p.set("ordine", ordine);
  // Le virgole tra gli stati restano leggibili nell'indirizzo.
  return p.toString().replace(/%2C/g, ",");
}

export function FascicoliArchivioClient({ fascicoli, errore }: FascicoliArchivioClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [filtri, setFiltri] = useState<Filtri>(() => filtriDaUrl(searchParams));
  const [ordine, setOrdine] = useState(() => {
    const { colonna, verso } = leggiOrdine(searchParams.get("ordine") ?? "");
    return `${colonna}-${verso}`;
  });
  const [visibili, setVisibili] = useState(PER_PAGINA);
  const [altriFiltriAperti, setAltriFiltriAperti] = useState(false);

  // I filtri vivono anche nell'indirizzo: aprendo una fascicolazione e
  // tornando indietro si ritrova l'elenco com'era, invece di ripartire da
  // capo. Con un piccolo ritardo, per non riscriverlo a ogni lettera (Safari
  // blocca le pagine che lo cambiano troppo spesso).
  useEffect(() => {
    const t = setTimeout(() => {
      const qs = urlDaFiltri(filtri, ordine);
      if (qs !== window.location.search.slice(1).replace(/%2C/g, ",")) {
        window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [filtri, ordine]);

  function cambia(patch: Partial<Filtri>) {
    setFiltri((prev) => ({ ...prev, ...patch }));
    setVisibili(PER_PAGINA);
  }

  function toggleStato(s: FascicoloStato) {
    cambia({ stati: filtri.stati.includes(s) ? filtri.stati.filter((x) => x !== s) : [...filtri.stati, s] });
  }

  const operatoriDisponibili = useMemo(() => {
    const nomi = new Set(fascicoli.map((f) => f.operatore).filter((o): o is string => Boolean(o)));
    // Un filtro arrivato dall'indirizzo resta visibile nel menu anche se
    // nessuna fascicolazione lo usa più: altrimenti l'elenco sarebbe vuoto
    // con il menu fermo su "Tutti".
    if (filtri.operatore) nomi.add(filtri.operatore);
    return [...nomi].sort((a, b) => a.localeCompare(b, "it"));
  }, [fascicoli, filtri.operatore]);

  const anniDisponibili = useMemo(() => {
    const anni = new Set(fascicoli.map((f) => annoLocale(f.dataCreazione)).filter(Boolean));
    if (filtri.anno) anni.add(filtri.anno);
    return [...anni].sort((a, b) => b.localeCompare(a));
  }, [fascicoli, filtri.anno]);

  // Tutti i filtri tranne lo stato: serve anche ai numeri sui pulsanti di
  // stato, che dicono quante se ne vedrebbero premendoli.
  const senzaStato = useMemo(
    () =>
      fascicoli.filter((f) => {
        if (filtri.operatore && f.operatore !== filtri.operatore) return false;
        if (filtri.pratica && f.asl !== (filtri.pratica === "asl")) return false;
        if (filtri.anno && annoLocale(f.dataCreazione) !== filtri.anno) return false;
        const giorno = giornoLocale(f.dataCreazione);
        if (filtri.dal && giorno < filtri.dal) return false;
        if (filtri.al && (!giorno || giorno > filtri.al)) return false;
        return cercaNeiCampi([f.numero, f.clienteNome, f.clienteCF, f.commessa], filtri.q);
      }),
    [fascicoli, filtri]
  );

  const { colonna, verso } = leggiOrdine(ordine);
  const filtrati = useMemo(() => {
    const segno = verso === "asc" ? 1 : -1;
    return senzaStato
      .filter((f) => filtri.stati.length === 0 || filtri.stati.includes(f.stato))
      .sort((a, b) => segno * CONFRONTI[colonna](a, b) || b.numero.localeCompare(a.numero));
  }, [senzaStato, filtri.stati, colonna, verso]);

  function ordinaPer(c: Colonna) {
    const versoIniziale = c === "creazione" || c === "modifica" || c === "numero" ? "desc" : "asc";
    setOrdine(`${c}-${c === colonna ? (verso === "asc" ? "desc" : "asc") : versoIniziale}`);
    setVisibili(PER_PAGINA);
  }

  const nAltriFiltri = [filtri.anno, filtri.pratica, filtri.operatore, filtri.dal, filtri.al].filter(Boolean).length;
  const qualcheFiltro = nAltriFiltri > 0 || filtri.stati.length > 0 || Boolean(filtri.q.trim());
  const dateInvertite = Boolean(filtri.dal && filtri.al && filtri.dal > filtri.al);
  const ordinamentoInElenco = ORDINAMENTI.some((o) => o.value === ordine);

  function azzera() {
    cambia(NESSUN_FILTRO);
  }

  return (
    <div className="wrap wide">
      <header className="page-header with-action">
        <div className="page-header-text">
          <Link href="/admin/fascicoli" className="fasc-indietro">
            ← Fascicolazioni Plantari
          </Link>
          <h1>Archivio fascicolazioni</h1>
          <p className="sub" role="status">
            {errore
              ? "Elenco non disponibile"
              : qualcheFiltro
                ? `${filtrati.length} di ${fascicoli.length} fascicolazioni`
                : `${fascicoli.length} fascicolazioni`}
          </p>
        </div>
        <Link href="/admin/fascicoli/nuovo" className="btn primary">
          + Nuova fascicolazione
        </Link>
      </header>

      {errore ? (
        <FascicoliErroreLettura>
          Non riesco a leggere le fascicolazioni dal foglio Google. I dati non sono andati persi: riprova tra qualche istante.
        </FascicoliErroreLettura>
      ) : fascicoli.length === 0 ? (
        <div className="panel">
          <p className="empty">
            <b>Nessuna fascicolazione ancora</b>
            Quando ne crei una, la ritrovi qui.
          </p>
        </div>
      ) : (
        <>
          <section className="panel" aria-label="Ricerca e filtri">
            <input
              type="search"
              className="searchbox"
              aria-label="Cerca nell'archivio"
              autoComplete="off"
              placeholder="Nome, codice fiscale, numero, commessa…"
              value={filtri.q}
              onChange={(e) => cambia({ q: e.target.value })}
            />

            <div className="chips fasc-stati" role="group" aria-label="Filtra per stato">
              <button
                type="button"
                className={`chip ${filtri.stati.length === 0 ? "active" : ""}`}
                aria-pressed={filtri.stati.length === 0}
                onClick={() => cambia({ stati: [] })}
              >
                Tutte <span className="fasc-chip-n">{senzaStato.length}</span>
              </button>
              {FASCICOLO_STATO_OPTIONS.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  className={`chip ${filtri.stati.includes(o.key) ? "active" : ""}`}
                  aria-pressed={filtri.stati.includes(o.key)}
                  onClick={() => toggleStato(o.key)}
                >
                  {o.label}{" "}
                  <span className="fasc-chip-n">{senzaStato.filter((f) => f.stato === o.key).length}</span>
                </button>
              ))}
            </div>

            <div className="fasc-barra">
              <button
                type="button"
                className="btn fasc-solo-telefono"
                aria-expanded={altriFiltriAperti}
                aria-controls="fasc-altri-filtri"
                onClick={() => setAltriFiltriAperti((v) => !v)}
              >
                {altriFiltriAperti ? "Nascondi filtri" : `Altri filtri${nAltriFiltri > 0 ? ` (${nAltriFiltri})` : ""}`}
              </button>
              <div className="field fasc-solo-telefono fasc-ordina">
                <select
                  aria-label="Ordina per"
                  value={ordine}
                  onChange={(e) => {
                    setOrdine(e.target.value);
                    setVisibili(PER_PAGINA);
                  }}
                >
                  {ORDINAMENTI.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                  {ordinamentoInElenco ? null : (
                    <option value={ordine}>
                      {COLONNE.find((c) => c.key === colonna)?.label} {verso === "asc" ? "↑" : "↓"}
                    </option>
                  )}
                </select>
              </div>
            </div>

            <div id="fasc-altri-filtri" className={`fasc-filtri ${altriFiltriAperti ? "aperti" : ""}`}>
              <div className="field">
                <label htmlFor="fascicoli-anno">Anno</label>
                <select id="fascicoli-anno" value={filtri.anno} onChange={(e) => cambia({ anno: e.target.value })}>
                  <option value="">Tutti</option>
                  {anniDisponibili.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="fascicoli-pratica">Pratica</label>
                <select
                  id="fascicoli-pratica"
                  value={filtri.pratica}
                  onChange={(e) => cambia({ pratica: e.target.value as Filtri["pratica"] })}
                >
                  <option value="">Tutte</option>
                  <option value="asl">ASL</option>
                  <option value="privati">Privati</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="fascicoli-operatore">Operatore</label>
                <select
                  id="fascicoli-operatore"
                  value={filtri.operatore}
                  onChange={(e) => cambia({ operatore: e.target.value })}
                >
                  <option value="">Tutti</option>
                  {operatoriDisponibili.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="fascicoli-data-da">Creata dal</label>
                <input
                  id="fascicoli-data-da"
                  type="date"
                  value={filtri.dal}
                  onChange={(e) => cambia({ dal: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="fascicoli-data-a">Al</label>
                <input
                  id="fascicoli-data-a"
                  type="date"
                  value={filtri.al}
                  onChange={(e) => cambia({ al: e.target.value })}
                />
              </div>
            </div>
            {dateInvertite ? (
              <p className="fasc-avviso" role="alert">
                La data «Creata dal» viene dopo la data «Al»: nessuna fascicolazione può corrispondere.
              </p>
            ) : null}
            {qualcheFiltro ? (
              <button type="button" className="btn-link fasc-link" onClick={azzera}>
                Azzera i filtri
              </button>
            ) : null}
          </section>

          <section className="panel" aria-label="Elenco fascicolazioni">
            {filtrati.length === 0 ? (
              <div className="empty">
                <b>Nessuna fascicolazione trovata</b>
                Nessun risultato con questi filtri.
                <div className="fasc-vuoto-azioni">
                  <button type="button" className="btn" onClick={azzera}>
                    Azzera i filtri
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="admin-table-wrap">
                  <table className="admin-table fasc-tabella">
                    <thead>
                      <tr>
                        {COLONNE.map((c) => (
                          <th
                            key={c.key}
                            aria-sort={colonna === c.key ? (verso === "asc" ? "ascending" : "descending") : undefined}
                          >
                            <button type="button" className="fasc-th" onClick={() => ordinaPer(c.key)}>
                              {c.label}
                              <span aria-hidden="true" className="fasc-th-freccia">
                                {colonna === c.key ? (verso === "asc" ? "↑" : "↓") : "↕"}
                              </span>
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filtrati.slice(0, visibili).map((f) => {
                        const href = `/admin/fascicoli/${encodeURIComponent(f.numero)}`;
                        return (
                          <tr
                            key={f.numero}
                            className="clickable-row"
                            // Comodità col mouse; da tastiera si usa il link sul nome.
                            onClick={(e) => {
                              if ((e.target as HTMLElement).closest("a")) return;
                              if (window.getSelection()?.toString()) return;
                              if (e.ctrlKey || e.metaKey) window.open(href, "_blank", "noopener");
                              else router.push(href);
                            }}
                          >
                            <td className="fasc-c-cliente">
                              <Link href={href} className="fasc-nome">
                                {f.clienteNome || "Senza nome"}
                              </Link>
                              {f.clienteCF ? <div className="meta">CF {f.clienteCF}</div> : null}
                            </td>
                            <td className="fasc-c-numero">
                              <span className="fasc-num">{f.numero}</span>
                              {f.commessa ? <div className="meta">Commessa {f.commessa}</div> : null}
                              {f.tipoDispositivo && f.tipoDispositivo !== "Plantari su misura" ? (
                                <div className="meta">{f.tipoDispositivo}</div>
                              ) : null}
                            </td>
                            <td className="fasc-c-data" data-label="Creata">
                              {fmtGiorno(f.dataCreazione)}
                            </td>
                            <td className="fasc-c-data" data-label="Modificata">
                              {fmtGiorno(f.ultimaModifica)}
                            </td>
                            <td className="fasc-c-stato">
                              <span className={`pill fascicolo-${f.stato}`}>{FASCICOLO_STATO_LABEL[f.stato]}</span>
                              {f.asl ? <span className="fasc-asl">ASL</span> : null}
                            </td>
                            <td className="fasc-c-operatore">{f.operatore || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {filtrati.length > visibili ? (
                  <div className="fasc-altre">
                    <button type="button" className="btn" onClick={() => setVisibili((v) => v + PER_PAGINA)}>
                      Mostra altre {Math.min(PER_PAGINA, filtrati.length - visibili)}
                    </button>
                    <span className="hint">
                      {visibili} di {filtrati.length}
                    </span>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
