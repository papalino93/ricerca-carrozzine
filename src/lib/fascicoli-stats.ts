// Calcola solo sull'elenco di fascicolazioni già in memoria (vedi
// device-stats.ts per lo stesso principio sul magazzino): nessuna lettura
// aggiuntiva da Google Sheets.

import { todayIso } from "./dates";
import { annoLocale, giornoLocale, type FascicoloRiga } from "./fascicoli-elenco";

export interface YearlyFascicoliStats {
  anno: number;
  totale: number;
  asl: number;
  privati: number;
}

export interface MonthlyFascicoliStats {
  /** Primo e ultimo giorno del mese, in ISO: sono i filtri dell'archivio. */
  dal: string;
  al: string;
  /** "Gennaio", "Febbraio"… */
  nome: string;
  totale: number;
  asl: number;
  privati: number;
}

const MESI = [
  "Gennaio",
  "Febbraio",
  "Marzo",
  "Aprile",
  "Maggio",
  "Giugno",
  "Luglio",
  "Agosto",
  "Settembre",
  "Ottobre",
  "Novembre",
  "Dicembre",
];

/** Anni per cui esiste almeno una fascicolazione creata, dal più recente
 * (l'anno in corso c'è sempre). L'anno è quello italiano: una fascicolazione
 * creata alle 00:30 del 1° gennaio in UTC risulterebbe dell'anno prima. */
export function availableFascicoliYears(fascicoli: FascicoloRiga[]): number[] {
  const years = new Set<number>([Number(todayIso().slice(0, 4))]);
  for (const f of fascicoli) {
    const year = Number(annoLocale(f.dataCreazione));
    if (year) years.add(year);
  }
  return [...years].sort((a, b) => b - a);
}

export function yearlyFascicoliStats(fascicoli: FascicoloRiga[], anno: number): YearlyFascicoliStats {
  const delAnno = fascicoli.filter((f) => Number(annoLocale(f.dataCreazione)) === anno);
  const asl = delAnno.filter((f) => f.asl).length;
  return { anno, totale: delAnno.length, asl, privati: delAnno.length - asl };
}

/** Un mese per riga. Dell'anno in corso si fermano al mese attuale: i mesi
 * che devono ancora arrivare sembrerebbero mesi senza lavoro. */
export function monthlyFascicoliStats(
  fascicoli: FascicoloRiga[],
  anno: number,
  oggi: string = todayIso()
): MonthlyFascicoliStats[] {
  const quanti = Number(oggi.slice(0, 4)) === anno ? Number(oggi.slice(5, 7)) : 12;
  const mesi = MESI.slice(0, quanti).map((nome, i) => {
    const mese = `${anno}-${String(i + 1).padStart(2, "0")}`;
    const ultimo = new Date(Date.UTC(anno, i + 1, 0)).getUTCDate();
    return { dal: `${mese}-01`, al: `${mese}-${ultimo}`, nome, totale: 0, asl: 0, privati: 0 };
  });
  for (const f of fascicoli) {
    const giorno = giornoLocale(f.dataCreazione);
    if (Number(giorno.slice(0, 4)) !== anno) continue;
    const mese = mesi[Number(giorno.slice(5, 7)) - 1];
    if (!mese) continue;
    mese.totale++;
    if (f.asl) mese.asl++;
    else mese.privati++;
  }
  return mesi;
}
