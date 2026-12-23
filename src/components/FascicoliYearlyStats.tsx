"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { FascicoloRiga } from "@/lib/fascicoli-elenco";
import { availableFascicoliYears, monthlyFascicoliStats, yearlyFascicoliStats } from "@/lib/fascicoli-stats";

export function FascicoliYearlyStats({ fascicoli }: { fascicoli: FascicoloRiga[] }) {
  const years = useMemo(() => availableFascicoliYears(fascicoli), [fascicoli]);
  const [anno, setAnno] = useState(() => years[0]);
  const stats = useMemo(() => yearlyFascicoliStats(fascicoli, anno), [fascicoli, anno]);
  const mesi = useMemo(() => monthlyFascicoliStats(fascicoli, anno), [fascicoli, anno]);
  const massimo = Math.max(1, ...mesi.map((m) => m.totale));
  const quota = (n: number) => (stats.totale > 0 ? ` · ${Math.round((n / stats.totale) * 100)}%` : "");

  const voci = [
    { label: `Plantari ${anno}`, valore: stats.totale, nota: "", href: `?anno=${anno}`, colore: "#175c22" },
    { label: "Pratiche ASL", valore: stats.asl, nota: quota(stats.asl), href: `?anno=${anno}&pratica=asl`, colore: "#2f5a8a" },
    { label: "Privati", valore: stats.privati, nota: quota(stats.privati), href: `?anno=${anno}&pratica=privati`, colore: "#6b4e93" },
  ];

  return (
    <section className="panel">
      <div className="fasc-panel-head">
        <h2>Statistiche per anno e mese</h2>
        <div className="field fasc-anno">
          <select aria-label="Anno delle statistiche" value={anno} onChange={(e) => setAnno(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="fasc-tiles fasc-tiles-3">
        {voci.map((v) => (
          <Link
            key={v.label}
            href={`/admin/fascicoli/archivio${v.href}`}
            className="stat-tile fasc-tile"
            style={{ "--stat-color": v.colore } as React.CSSProperties}
          >
            <span className="stat-count">{v.valore}</span>
            <span className="stat-label">
              {v.label}
              {v.nota}
            </span>
          </Link>
        ))}
      </div>
      <table className="fasc-mesi">
        <caption className="sr-only">Plantari mese per mese, {anno}</caption>
        <thead>
          <tr>
            <th scope="col">Mese</th>
            <th scope="col" className="fasc-mesi-barra" aria-hidden="true" />
            <th scope="col">Plantari</th>
            <th scope="col">ASL</th>
            <th scope="col">Privati</th>
          </tr>
        </thead>
        <tbody>
          {mesi.map((m) => (
            <tr key={m.dal} className={m.totale === 0 ? "vuoto" : undefined}>
              <th scope="row">
                {m.totale > 0 ? (
                  <Link href={`/admin/fascicoli/archivio?dal=${m.dal}&al=${m.al}`} prefetch={false}>
                    {m.nome}
                  </Link>
                ) : (
                  m.nome
                )}
              </th>
              <td className="fasc-mesi-barra" aria-hidden="true">
                <span style={{ width: `${(m.asl / massimo) * 100}%`, background: "#2f5a8a" }} />
                <span style={{ width: `${(m.privati / massimo) * 100}%`, background: "#6b4e93" }} />
              </td>
              <td>{m.totale}</td>
              <td>{m.asl}</td>
              <td>{m.privati}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
