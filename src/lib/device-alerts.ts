// Regole "cosa richiede attenzione" del magazzino, in un posto solo: il
// conteggio degli avvisi, il filtro che si apre cliccandoli e la data
// colorata nella riga devono dare sempre la stessa risposta. Nessuna
// dipendenza dal server: usato dai componenti client.

import { todayIso } from "./dates";
import type { Device } from "./device-types";

/** Oltre questa durata un noleggio va ricontrollato anche senza una data di
 * rientro superata. */
export const NOLEGGIO_LUNGO_GG = 30;
/** Oltre questi giorni la sanificazione di un ausilio pronto va rifatta. */
export const SANIFICAZIONE_VECCHIA_GG = 30;
/** Quanto prima avvisare di un rientro in arrivo. */
export const IN_SCADENZA_GG = 7;

/**
 * Giorni di calendario da oggi (ora italiana) a una data ISO: 0 = oggi,
 * negativo = passata. Confronta due giorni e non due istanti: con
 * `Date.now()` un rientro previsto per oggi risultava "scaduto" già da
 * mezzogiorno. Null se la data manca o non è leggibile.
 */
export function giorniA(iso: string | null, oggi = todayIso()): number | null {
  if (!iso) return null;
  const n = (Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${oggi}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** Giorni trascorsi da una data ISO (0 = oggi). */
export function giorniDa(iso: string | null, oggi = todayIso()): number | null {
  const n = giorniA(iso, oggi);
  return n == null ? null : 0 - n;
}

export type Avviso = "scaduti" | "in-scadenza" | "lunghi" | "sanificazione" | "incompleti";

export const AVVISI: Avviso[] = ["scaduti", "in-scadenza", "lunghi", "sanificazione", "incompleti"];

export function haAvviso(d: Device, avviso: Avviso, oggi = todayIso()): boolean {
  if (d.archiviato) return false;
  switch (avviso) {
    case "scaduti": {
      const g = d.stato === "noleggiato" ? giorniA(d.alPrevisto, oggi) : null;
      return g != null && g < 0;
    }
    case "in-scadenza": {
      const g = d.stato === "noleggiato" ? giorniA(d.alPrevisto, oggi) : null;
      return g != null && g >= 0 && g <= IN_SCADENZA_GG;
    }
    case "lunghi":
      // Un ausilio si segnala una volta sola, con il motivo più grave: chi è
      // già oltre la data di rientro sta fra gli scaduti.
      return (
        d.stato === "noleggiato" &&
        (giorniDa(d.dal, oggi) ?? 0) > NOLEGGIO_LUNGO_GG &&
        !haAvviso(d, "scaduti", oggi)
      );
    case "sanificazione":
      // Mai sanificato = caso peggiore, non "a posto".
      return d.stato === "disponibile" && (giorniDa(d.sanificazione, oggi) ?? Infinity) > SANIFICAZIONE_VECCHIA_GG;
    case "incompleti":
      return !(d.marca && d.modello);
  }
}

/** Testo dell'avviso, concordato con il numero ("1 noleggio scaduto"). */
export function testoAvviso(avviso: Avviso, n: number): string {
  const uno = n === 1;
  switch (avviso) {
    case "scaduti":
      return uno ? "rientro scaduto" : "rientri scaduti";
    case "in-scadenza":
      return uno ? `rientro nei prossimi ${IN_SCADENZA_GG} giorni` : `rientri nei prossimi ${IN_SCADENZA_GG} giorni`;
    case "lunghi":
      return uno ? `noleggio da oltre ${NOLEGGIO_LUNGO_GG} giorni` : `noleggi da oltre ${NOLEGGIO_LUNGO_GG} giorni`;
    case "sanificazione":
      return uno
        ? `disponibile non sanificato da oltre ${SANIFICAZIONE_VECCHIA_GG} giorni`
        : `disponibili non sanificati da oltre ${SANIFICAZIONE_VECCHIA_GG} giorni`;
    case "incompleti":
      return uno ? "scheda senza marca o modello" : "schede senza marca o modello";
  }
}
