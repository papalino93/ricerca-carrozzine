// Nessuna dipendenza da googleapis: calcola solo su un elenco di Device già
// in memoria, così lo stesso elenco caricato per il magazzino alimenta anche
// le statistiche, senza una seconda lettura da Google Sheets.

import { todayIso } from "./dates";
import type { Device } from "./device-types";

export interface YearlyDeviceStats {
  anno: number;
  aggiunti: { conteggio: number; totaleAcquisto: number; senzaPrezzo: number };
  venduti: { conteggio: number; totaleVendita: number; senzaPrezzo: number };
  rottamati: { conteggio: number };
}

function yearOf(iso: string | null): number | null {
  if (!iso) return null;
  const year = Number(iso.slice(0, 4));
  // Una data scritta male nel foglio ("0026-…") non deve creare un anno
  // fantasma nel selettore.
  return Number.isInteger(year) && year >= 1990 && year <= 2100 ? year : null;
}

/** Anni per cui esiste almeno un dato (inserimento o uscita), dal più
 * recente: popola il selettore senza mostrare anni vuoti. */
export function availableStatsYears(devices: Device[]): number[] {
  const years = new Set<number>();
  for (const d of devices) {
    const inserito = yearOf(d.dataInserimento);
    if (inserito) years.add(inserito);
    const uscito = yearOf(d.dataArchiviazione);
    if (uscito) years.add(uscito);
  }
  // L'anno italiano, non quello del server (vedi todayIso).
  years.add(Number(todayIso().slice(0, 4)));
  return [...years].sort((a, b) => b - a);
}

function somma(devices: Device[], campo: "prezzoAcquisto" | "prezzoVendita"): number {
  // In centesimi: sommando decimali in virgola mobile comparivano code
  // come 0,30000000000000004.
  return devices.reduce((n, d) => n + Math.round((d[campo] ?? 0) * 100), 0) / 100;
}

export function yearlyDeviceStats(devices: Device[], anno: number): YearlyDeviceStats {
  const aggiunti = devices.filter((d) => yearOf(d.dataInserimento) === anno);
  const usciti = devices.filter((d) => yearOf(d.dataArchiviazione) === anno);
  const venduti = usciti.filter((d) => d.archiviato === "venduto");

  return {
    anno,
    aggiunti: {
      conteggio: aggiunti.length,
      totaleAcquisto: somma(aggiunti, "prezzoAcquisto"),
      senzaPrezzo: aggiunti.filter((d) => d.prezzoAcquisto == null).length,
    },
    venduti: {
      conteggio: venduti.length,
      totaleVendita: somma(venduti, "prezzoVendita"),
      senzaPrezzo: venduti.filter((d) => d.prezzoVendita == null).length,
    },
    rottamati: { conteggio: usciti.filter((d) => d.archiviato === "rottamato").length },
  };
}

/** Ausili inseriti prima che la data venisse registrata: non compaiono in
 * nessun anno, ed è giusto dirlo invece di far sembrare i conti sbagliati. */
export function senzaDataInserimento(devices: Device[]): number {
  return devices.filter((d) => yearOf(d.dataInserimento) == null).length;
}
