"use client";

import { useMemo, useState } from "react";
import type { Device } from "@/lib/device-types";
import { availableStatsYears, senzaDataInserimento, yearlyDeviceStats } from "@/lib/device-stats";
import { fmtEuro } from "@/lib/tariffe-types";

export function DeviceYearlyStats({ devices }: { devices: Device[] }) {
  const years = useMemo(() => availableStatsYears(devices), [devices]);
  const [scelto, setScelto] = useState<number | null>(null);
  // Se l'anno scelto sparisce (es. ripristinato l'unico venduto) si torna al
  // più recente invece di mostrare una tendina senza valore.
  const anno = scelto != null && years.includes(scelto) ? scelto : years[0];
  const stats = useMemo(() => yearlyDeviceStats(devices, anno), [devices, anno]);
  const prima = useMemo(() => yearlyDeviceStats(devices, anno - 1), [devices, anno]);
  const senzaData = useMemo(() => senzaDataInserimento(devices), [devices]);

  const voci = [
    {
      titolo: "Aggiunti",
      n: stats.aggiunti.conteggio,
      prima: prima.aggiunti.conteggio,
      importo: `${fmtEuro(stats.aggiunti.totaleAcquisto)} di acquisti`,
      senzaPrezzo: stats.aggiunti.senzaPrezzo,
    },
    {
      titolo: "Venduti",
      n: stats.venduti.conteggio,
      prima: prima.venduti.conteggio,
      importo: `${fmtEuro(stats.venduti.totaleVendita)} di vendita stimata`,
      senzaPrezzo: stats.venduti.senzaPrezzo,
    },
    { titolo: "Rottamati", n: stats.rottamati.conteggio, prima: prima.rottamati.conteggio, importo: null, senzaPrezzo: 0 },
  ];

  return (
    <section className="panel mag-stats" aria-labelledby="mag-stats-titolo">
      <div className="mag-stats-testa">
        <h2 id="mag-stats-titolo">Entrate e uscite del magazzino</h2>
        <label className="mag-stats-anno">
          Anno
          <select value={anno} onChange={(e) => setScelto(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </div>
      <dl className="mag-stats-voci">
        {voci.map((v) => (
          <div key={v.titolo}>
            <dt>{v.titolo}</dt>
            <dd>
              <b>{v.n}</b>
              {v.importo ? <span>{v.importo}</span> : null}
              {v.senzaPrezzo > 0 ? <span>{v.senzaPrezzo} senza prezzo in scheda</span> : null}
              <span>
                nel {anno - 1}: {v.prima}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      {senzaData > 0 ? (
        <p className="hint">
          {senzaData === 1 ? "1 ausilio non ha" : `${senzaData} ausili non hanno`} la data di inserimento e non{" "}
          {senzaData === 1 ? "è contato" : "sono contati"} fra gli aggiunti.
        </p>
      ) : null}
    </section>
  );
}
