import "server-only";
import { azzeraNumeroNoleggio, prossimoNumeroNoleggio, START_NOLEGGIO } from "./counter";
import { listDevices } from "./devices";
import { readSheet, writeSheet } from "./sheets";
import { createSnapshot } from "./snapshot";

/** Dove resta scritto il numero di un contratto già chiuso. */
// Per posizione, come le leggono history.ts, documentLog.ts e clients.ts: nei
// fogli più vecchi la stessa colonna ha un'intestazione diversa.
const COL_STORICO = 5;
const COLONNE: { tab: string; col: number }[] = [
  { tab: "Storico", col: COL_STORICO },
  { tab: "Documenti", col: 3 },
  { tab: "Clienti", col: 2 },
];

export interface Numerazione {
  inizio: number;
  /** Il numero che prenderà il prossimo contratto. */
  prossimo: number;
  /** Numeri da `inizio` in su già usati nello storico, in ordine. */
  usati: number[];
  /** Ausili ancora fuori con uno di quei numeri: bloccano l'azzeramento. */
  inCorso: { codice: string; contratto: string }[];
}

export class NumerazioneError extends Error {}

const daLiberare = (v: string | undefined) => /^\s*\d+\s*$/.test(v ?? "") && Number(v) >= START_NOLEGGIO;

export async function leggiNumerazione(): Promise<Numerazione> {
  const [devices, storico] = await Promise.all([listDevices(), readSheet("Storico")]);
  const usati = new Set(storico.slice(1).map((r) => r[COL_STORICO]).filter(daLiberare).map(Number));
  const inCorso = devices
    .filter((d) => daLiberare(d.contratto ?? undefined))
    .map((d) => ({ codice: d.codice, contratto: d.contratto! }));
  return {
    inizio: START_NOLEGGIO,
    prossimo: await prossimoNumeroNoleggio([
      ...devices.map((d) => d.contratto),
      ...storico.slice(1).map((r) => r[COL_STORICO] ?? null),
    ]),
    usati: [...usati].sort((a, b) => a - b),
    inCorso,
  };
}

/**
 * Fa ripartire i contratti da 10000 dopo le prove.
 *
 * I numeri già usati non si cancellano: nello storico diventano "10003
 * (prova)". Senza, il primo contratto vero con lo stesso numero si
 * confonderebbe con quello di prova, documento firmato compreso.
 *
 * `visti` sono i numeri che l'operatore aveva davanti quando ha confermato:
 * se nel frattempo ne è nato un altro potrebbe essere un contratto vero, e
 * ci si ferma.
 */
export async function azzeraNumerazione(visti: number[]): Promise<Numerazione> {
  const stato = await leggiNumerazione();
  if (stato.inCorso.length > 0) {
    throw new NumerazioneError(
      `Ci sono ausili ancora a noleggio con questi numeri: ${stato.inCorso
        .map((d) => `${d.codice} (n. ${d.contratto})`)
        .join(", ")}. Se sono prove, segnali come restituiti e riprova.`
    );
  }
  if (stato.usati.join() !== visti.join()) {
    throw new NumerazioneError(
      "Nel frattempo è stato registrato un altro contratto: non ho cambiato nulla. Ricarica la pagina e ricontrolla."
    );
  }
  const copia = await createSnapshot();
  if (copia.tabs.some((t) => t.errore)) {
    throw new NumerazioneError("La copia di sicurezza non è riuscita: non ho cambiato nulla. Riprova fra qualche minuto.");
  }

  // Il contatore per ultimo: se una scrittura si ferma a metà, i numeri nuovi
  // continuano semplicemente dopo i vecchi e si può riprovare.
  for (const { tab, col } of COLONNE) {
    const righe = await readSheet(tab);
    let cambiate = 0;
    const nuove = righe.map((riga, i) => {
      if (i === 0 || !daLiberare(riga[col])) return riga;
      cambiate++;
      const nuova = [...riga];
      nuova[col] = `${riga[col].trim()} (prova)`;
      return nuova;
    });
    if (cambiate > 0) await writeSheet(tab, nuove);
  }
  await azzeraNumeroNoleggio();
  return leggiNumerazione();
}
