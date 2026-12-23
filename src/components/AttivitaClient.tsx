"use client";

import { useMemo, useState } from "react";
import type { Attivita } from "@/lib/attivita";
import { matchesQuery } from "@/lib/search-match";
import { IconAttivita } from "./ReceptionIcons";

const PER_VOLTA = 100;

// Sempre ora italiana: il server salva in UTC, e un'operazione delle 23:30
// non deve comparire (né farsi filtrare) nel giorno sbagliato.
const FMT_DATA = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const FMT_ORA = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  hour: "2-digit",
  minute: "2-digit",
});
/** yyyy-mm-dd sul fuso italiano, confrontabile con i campi data. */
const FMT_GIORNO = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" });

function data(iso: string): Date | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function AttivitaClient({ attivita, errore }: { attivita: Attivita[]; errore: boolean }) {
  const [query, setQuery] = useState("");
  const [chi, setChi] = useState("");
  const [dal, setDal] = useState("");
  const [al, setAl] = useState("");
  const [visibili, setVisibili] = useState(PER_VOLTA);

  const persone = useMemo(() => [...new Set(attivita.map((a) => a.chi).filter(Boolean))].sort(), [attivita]);

  const filtrate = useMemo(() => {
    const q = query.trim().toLowerCase();
    return attivita.filter((a) => {
      if (chi && a.chi !== chi) return false;
      if (dal || al) {
        const d = data(a.quando);
        if (!d) return false;
        const giorno = FMT_GIORNO.format(d);
        if (dal && giorno < dal) return false;
        if (al && giorno > al) return false;
      }
      return !q || matchesQuery([a.chi, a.azione, a.oggetto, a.dettaglio].join(" ").toLowerCase(), q);
    });
  }, [attivita, query, chi, dal, al]);

  return (
    <div className="wrap wide">
      <header className="page-header">
        <div className="page-title-row">
          <span className="page-title-icon">
            <IconAttivita />
          </span>
          <h1>Chi ha fatto cosa</h1>
        </div>
        <p className="sub">
          Ogni modifica con l&apos;account che l&apos;ha fatta. Si conservano gli ultimi 12 mesi.
        </p>
      </header>

      {errore ? (
        <div className="banner error" role="alert">
          Registro non leggibile in questo momento: ricarica la pagina tra qualche secondo.
        </div>
      ) : null}

      <div className="panel">
        <input
          className="searchbox"
          style={{ marginBottom: 14 }}
          aria-label="Cerca nel registro"
          placeholder="Cerca per operazione, numero, codice, cliente…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="field-row tre">
          <div className="field">
            <label htmlFor="attivita-chi">Chi</label>
            <select id="attivita-chi" value={chi} onChange={(e) => setChi(e.target.value)}>
              <option value="">Tutti</option>
              {persone.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="attivita-dal">Dal</label>
            <input id="attivita-dal" type="date" value={dal} onChange={(e) => setDal(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="attivita-al">Al</label>
            <input id="attivita-al" type="date" value={al} onChange={(e) => setAl(e.target.value)} />
          </div>
        </div>
      </div>

      {filtrate.length === 0 ? (
        errore ? null : (
          <div className="panel">
            <p className="hint" style={{ margin: 0 }}>
              {attivita.length === 0
                ? "Ancora nessuna operazione registrata: il registro parte da quando è stato attivato."
                : "Nessuna operazione corrisponde ai filtri."}
            </p>
          </div>
        )
      ) : (
        <div className="panel">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Chi</th>
                  <th>Operazione</th>
                  <th>Su cosa</th>
                  <th>Dettaglio</th>
                </tr>
              </thead>
              <tbody>
                {filtrate.slice(0, visibili).map((a, i) => {
                  const d = data(a.quando);
                  return (
                    <tr key={`${a.quando}-${i}`}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {d ? `${FMT_DATA.format(d)} · ${FMT_ORA.format(d)}` : a.quando}
                      </td>
                      <td>
                        <strong>{a.chi || "—"}</strong>
                      </td>
                      <td>{a.azione}</td>
                      <td>{a.oggetto || "—"}</td>
                      <td>{a.dettaglio || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtrate.length > visibili ? (
            <div className="card-actions" style={{ marginTop: 14 }}>
              <button className="btn" type="button" onClick={() => setVisibili((v) => v + PER_VOLTA)}>
                Mostra altre ({filtrate.length - visibili})
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
