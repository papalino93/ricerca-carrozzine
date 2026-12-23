"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FASCICOLO_STATO_COLOR, FASCICOLO_STATO_LABEL } from "@/lib/fascicoli-types";
import {
  cercaNeiCampi,
  fmtQuando,
  isDaCompletare,
  ordinaPerPertinenza,
  STATI_DA_COMPLETARE,
  type ClienteRiga,
  type FascicoloRiga,
} from "@/lib/fascicoli-elenco";
import { frecceNeiRisultati } from "@/lib/frecce-risultati";
import { IconCerca, IconFascicoli } from "./ReceptionIcons";
import { FascicoliYearlyStats } from "./FascicoliYearlyStats";
import { FascicoliErroreLettura } from "./FascicoliErroreLettura";

interface FascicoliDashboardClientProps {
  fascicoli: FascicoloRiga[];
  clients: ClienteRiga[];
  erroreFascicoli: boolean;
  erroreClienti: boolean;
  /** Oggi (yyyy-mm-dd, ora italiana), calcolato dal server: così "oggi" e
   * "ieri" sono identici nel primo disegno di server e browser. */
  oggi: string;
}

const MAX_RISULTATI = 6;
const MAX_ELENCO = 6;

function hrefFascicolo(numero: string): string {
  return `/admin/fascicoli/${encodeURIComponent(numero)}`;
}

function RigaFascicolo({ f, dettaglio }: { f: FascicoloRiga; dettaglio: React.ReactNode }) {
  return (
    <li>
      <Link href={hrefFascicolo(f.numero)} className="search-result-item fasc-riga" data-risultato>
        <span className="fasc-riga-testo">
          <strong>{f.clienteNome}</strong>
          <span className="fasc-riga-meta">
            <span className="fasc-num">{f.numero}</span> · {dettaglio}
          </span>
        </span>
        <span className={`pill fascicolo-${f.stato}`}>{FASCICOLO_STATO_LABEL[f.stato]}</span>
      </Link>
    </li>
  );
}

export function FascicoliDashboardClient({
  fascicoli,
  clients,
  erroreFascicoli,
  erroreClienti,
  oggi,
}: FascicoliDashboardClientProps) {
  const [query, setQuery] = useState("");
  const [recentiPer, setRecentiPer] = useState<"modifica" | "creazione">("modifica");

  // In cima le più ferme: sono quelle che rischiano di essere dimenticate.
  const daCompletare = useMemo(
    () => fascicoli.filter(isDaCompletare).sort((a, b) => a.ultimaModifica.localeCompare(b.ultimaModifica)),
    [fascicoli]
  );

  const recenti = useMemo(() => {
    const campo = recentiPer === "modifica" ? "ultimaModifica" : "dataCreazione";
    return [...fascicoli].sort((a, b) => b[campo].localeCompare(a[campo])).slice(0, MAX_ELENCO);
  }, [fascicoli, recentiPer]);

  // Ricerca rapida unica su clienti e fascicolazioni: chi cerca "Rossi" o un
  // numero commessa non deve sapere in anticipo se sta cercando una
  // persona o una pratica già aperta.
  const q = query.trim();
  const { fascicoliTrovati, clientiTrovati } = useMemo(() => {
    if (!q) return { fascicoliTrovati: [], clientiTrovati: [] };
    return {
      fascicoliTrovati: ordinaPerPertinenza(
        fascicoli.filter((f) => cercaNeiCampi([f.numero, f.clienteNome, f.clienteCF, f.commessa], q)),
        q,
        (f) => f.clienteNome
      ),
      clientiTrovati: ordinaPerPertinenza(
        clients.filter((c) => cercaNeiCampi([c.nome, c.codiceFiscale, c.telefono, c.cellulare], q)),
        q,
        (c) => c.nome
      ),
    };
  }, [q, clients, fascicoli]);

  const conta = (stato: FascicoloRiga["stato"]) => fascicoli.filter((f) => f.stato === stato).length;
  const tiles = [
    {
      label: "Da completare",
      valore: daCompletare.length,
      href: `?stato=${STATI_DA_COMPLETARE.join(",")}`,
      colore: FASCICOLO_STATO_COLOR.bozza,
    },
    { label: "Complete", valore: conta("completo"), href: "?stato=completo", colore: FASCICOLO_STATO_COLOR.completo },
    { label: "Prodotte", valore: conta("prodotto"), href: "?stato=prodotto", colore: FASCICOLO_STATO_COLOR.prodotto },
    { label: "Consegnate", valore: conta("consegnato"), href: "?stato=consegnato", colore: FASCICOLO_STATO_COLOR.consegnato },
    { label: "Archiviate", valore: conta("archiviato"), href: "?stato=archiviato", colore: FASCICOLO_STATO_COLOR.archiviato },
    { label: "Tutte", valore: fascicoli.length, href: "", colore: "#17301b" },
  ];

  const hrefNuova = q && !/\d/.test(q) ? `/admin/fascicoli/nuovo?cliente=${encodeURIComponent(q)}` : "/admin/fascicoli/nuovo";

  return (
    <div className="wrap wide">
      <header className="page-header with-action">
        <div className="page-header-text">
          <div className="page-title-row">
            <h1>Fascicolazioni Plantari</h1>
          </div>
          <p className="sub">Anagrafica, anamnesi e produzione dei plantari su misura, in un&apos;unica fascicolazione digitale.</p>
        </div>
        <div className="fasc-azioni">
          <Link href="/admin/fascicoli/archivio" className="btn">
            <span className="btn-icon"><IconFascicoli /></span>Archivio
          </Link>
          <Link href="/admin/fascicoli/nuovo" className="btn primary">
            + Nuova fascicolazione
          </Link>
        </div>
      </header>

      {erroreFascicoli ? (
        <FascicoliErroreLettura>
          Non riesco a leggere le fascicolazioni dal foglio Google. I dati non sono andati persi: riprova tra qualche istante.
        </FascicoliErroreLettura>
      ) : null}
      {erroreClienti && !erroreFascicoli ? (
        <FascicoliErroreLettura>
          Non riesco a leggere l&apos;anagrafica clienti: la ricerca qui sotto trova solo le fascicolazioni.
        </FascicoliErroreLettura>
      ) : null}

      <section className="panel" onKeyDown={frecceNeiRisultati}>
        <h2>
          <label htmlFor="fasc-cerca">
            <span className="btn-icon"><IconCerca /></span>Cerca cliente o fascicolazione
          </label>
        </h2>
        <input
          id="fasc-cerca"
          type="search"
          className="searchbox"
          autoComplete="off"
          placeholder="Nome, codice fiscale, telefono, numero…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {q ? (
          <div className="fasc-risultati">
            <p className="sr-only" role="status">
              {fascicoliTrovati.length} fascicolazioni e {clientiTrovati.length} clienti trovati
            </p>
            {fascicoliTrovati.length > 0 ? (
              <>
                <h3 className="fasc-gruppo">Fascicolazioni</h3>
                <ul className="search-result-list">
                  {fascicoliTrovati.slice(0, MAX_RISULTATI).map((f) => (
                    <RigaFascicolo
                      key={f.numero}
                      f={f}
                      dettaglio={f.commessa ? `commessa ${f.commessa}` : `creata ${fmtQuando(f.dataCreazione, oggi)}`}
                    />
                  ))}
                </ul>
                {fascicoliTrovati.length > MAX_RISULTATI ? (
                  <Link href={`/admin/fascicoli/archivio?q=${encodeURIComponent(q)}`} className="fasc-link">
                    Vedi tutte le {fascicoliTrovati.length} in archivio →
                  </Link>
                ) : null}
              </>
            ) : null}
            {clientiTrovati.length > 0 ? (
              <>
                <h3 className="fasc-gruppo">Nuova fascicolazione per…</h3>
                <ul className="search-result-list">
                  {clientiTrovati.slice(0, MAX_RISULTATI).map((c) => (
                    <li key={c.nome}>
                      <Link
                        href={`/admin/fascicoli/nuovo?cliente=${encodeURIComponent(c.nome)}`}
                        className="search-result-item fasc-riga"
                        data-risultato
                      >
                        <span className="fasc-riga-testo">
                          <strong>{c.nome}</strong>
                          <span className="fasc-riga-meta">
                            {[c.codiceFiscale && `CF ${c.codiceFiscale}`, c.cellulare || c.telefono]
                              .filter(Boolean)
                              .join(" · ") || "In anagrafica"}
                          </span>
                        </span>
                        <span className="fasc-riga-piu" aria-hidden="true">+</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {clientiTrovati.length > MAX_RISULTATI ? (
                  <p className="hint">Altri {clientiTrovati.length - MAX_RISULTATI} clienti: scrivi qualche lettera in più.</p>
                ) : null}
              </>
            ) : null}
            {fascicoliTrovati.length === 0 && clientiTrovati.length === 0 ? (
              <div className="fasc-vuoto">
                <p>Nessuna fascicolazione e nessun cliente per «{q}».</p>
                <Link href={hrefNuova} className="btn">
                  + Nuova fascicolazione
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {erroreFascicoli ? null : fascicoli.length === 0 ? (
        <section className="panel">
          <p className="empty">
            <b>Nessuna fascicolazione ancora</b>
            Crea la prima fascicolazione plantare: bastano il cliente e un clic.
          </p>
        </section>
      ) : (
        <>
          <nav className="fasc-tiles" aria-label="Fascicolazioni per stato">
            {tiles.map((t) => (
              <Link
                key={t.label}
                href={`/admin/fascicoli/archivio${t.href}`}
                className="stat-tile fasc-tile"
                style={{ "--stat-color": t.colore } as React.CSSProperties}
              >
                <span className="stat-count">{t.valore}</span>
                <span className="stat-label">{t.label}</span>
              </Link>
            ))}
          </nav>

          <div className="fasc-colonne">
            <section className="panel">
              <div className="fasc-panel-head">
                <h2>Da completare</h2>
                {daCompletare.length > 1 ? <span className="hint">prima le più ferme</span> : null}
              </div>
              {daCompletare.length === 0 ? (
                <p className="empty">
                  <b>Tutto in ordine</b>
                  Nessuna fascicolazione da completare.
                </p>
              ) : (
                <>
                  <ul className="search-result-list">
                    {daCompletare.slice(0, MAX_ELENCO).map((f) => (
                      <RigaFascicolo
                        key={f.numero}
                        f={f}
                        dettaglio={
                          <>
                            modificata {fmtQuando(f.ultimaModifica, oggi)}
                            {f.mancanti.length > 0 ? (
                              <span className="fasc-mancanti">Da compilare: {f.mancanti.join(", ")}</span>
                            ) : null}
                          </>
                        }
                      />
                    ))}
                  </ul>
                  {daCompletare.length > MAX_ELENCO ? (
                    <Link href={`/admin/fascicoli/archivio?stato=${STATI_DA_COMPLETARE.join(",")}`} className="fasc-link">
                      Vedi tutte le {daCompletare.length} da completare →
                    </Link>
                  ) : null}
                </>
              )}
            </section>

            <section className="panel">
              <div className="fasc-panel-head">
                <h2>{recentiPer === "modifica" ? "Modificate di recente" : "Create di recente"}</h2>
                <div className="chips" role="group" aria-label="Ordina le recenti per">
                  <button
                    type="button"
                    className={`chip ${recentiPer === "modifica" ? "active" : ""}`}
                    aria-pressed={recentiPer === "modifica"}
                    onClick={() => setRecentiPer("modifica")}
                  >
                    Modificate
                  </button>
                  <button
                    type="button"
                    className={`chip ${recentiPer === "creazione" ? "active" : ""}`}
                    aria-pressed={recentiPer === "creazione"}
                    onClick={() => setRecentiPer("creazione")}
                  >
                    Create
                  </button>
                </div>
              </div>
              <ul className="search-result-list">
                {recenti.map((f) => (
                  <RigaFascicolo
                    key={f.numero}
                    f={f}
                    dettaglio={
                      <>
                        {fmtQuando(recentiPer === "modifica" ? f.ultimaModifica : f.dataCreazione, oggi)}
                        {f.operatore ? ` · ${f.operatore}` : ""}
                      </>
                    }
                  />
                ))}
              </ul>
              <Link href="/admin/fascicoli/archivio" className="fasc-link">
                Vai all&apos;archivio →
              </Link>
            </section>
          </div>

          <FascicoliYearlyStats fascicoli={fascicoli} />
        </>
      )}
    </div>
  );
}
