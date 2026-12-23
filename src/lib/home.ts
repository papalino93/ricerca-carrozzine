import "server-only";
import { readRange } from "./sheets";

/** Esito di una lettura che può fallire senza trascinarsi dietro la pagina:
 * chi la usa deve sapere se un elenco è vuoto perché non c'è niente o
 * perché Google Sheets non ha risposto. */
export interface Lettura<T> {
  ok: boolean;
  v: T;
}

export function leggi<T>(lettura: Promise<T>, vuoto: T): Promise<Lettura<T>> {
  return lettura.then(
    (v) => ({ ok: true, v }),
    () => ({ ok: false, v: vuoto })
  );
}

export interface FascicolazioneRicerca {
  numero: string;
  cliente: string;
}

/**
 * Numero e cliente di ogni fascicolazione, per la sola ricerca della home.
 *
 * Non si usa listFascicoli: quella scarica anche il contenuto completo
 * (fino a 45.000 caratteri per pratica), decine di volte più pesante di
 * quello che serve qui, a ogni apertura della home. Le due colonne sono le
 * prime della tab FascicoliPlantari (vedi HEADER in fascicoli.ts).
 */
export async function listFascicolazioniRicerca(): Promise<FascicolazioneRicerca[]> {
  const rows = await readRange("FascicoliPlantari!A:B");
  return rows
    .slice(1)
    .filter((r) => r[0])
    .map((r) => ({ numero: r[0], cliente: r[1] ?? "" }))
    .sort((a, b) => (a.numero < b.numero ? 1 : -1));
}
