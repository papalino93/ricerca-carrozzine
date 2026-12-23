// Funzioni condivise dalle schermate del noleggio al banco (ricerca, card,
// vista rapida, verbale). Nessuna dipendenza dal server: le importano solo
// componenti client.

import type { Device } from "./device-types";
import { todayIso } from "./dates";
import { matchesQuery } from "./search-match";
import { giorniTra } from "./tariffe-types";

export function fmtDateIt(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Da quanti giorni l'ausilio è fuori, o null se non si può dire (nessuna
 * data, o una data scritta a mano sul foglio in un altro formato). */
export function giorniFuori(dal: string | null, al: string = todayIso()): number | null {
  if (!dal || !ISO_DATE.test(dal) || !ISO_DATE.test(al) || dal > al) return null;
  return giorniTra(dal, al);
}

/** Giorni di ritardo rispetto al rientro previsto, 0 se non è in ritardo. */
export function giorniRitardo(d: Device): number {
  if (d.stato !== "noleggiato" || !d.alPrevisto || !ISO_DATE.test(d.alPrevisto)) return 0;
  const oggi = todayIso();
  return d.alPrevisto < oggi ? giorniTra(d.alPrevisto, oggi) : 0;
}

function pieghe(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Sigle come "N103" o "L401": lettere e cifre attaccate. */
const SIGLA = /^[a-z]+\d+[a-z]*$/;

/**
 * Ricerca libera del banco, in tutto il magazzino.
 *
 * - Il codice esatto vince sempre: un link diretto a un ausilio (dalla home,
 *   da "Da tenere d'occhio") deve aprire quello e basta.
 * - Una sigla non è mai un refuso di un'altra: per "N12" valgono solo i
 *   codici che la contengono, non quelli diversi di un carattere.
 * - Un numero corto ("44") è una larghezza o un pezzo di codice: cercarlo
 *   anche dentro i numeri di telefono riempiva i risultati di clienti a caso.
 */
export function cercaDispositivi(devices: Device[], query: string): Device[] {
  const q = pieghe(query.trim()).replace(/\s+/g, " ");
  if (!q) return devices;

  const esatti = devices.filter((d) => pieghe(d.codice) === q);
  if (esatti.length) return esatti;

  const soloCifre = /^[\d\s+./-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  const numeroCorto = soloCifre.length > 0 && soloCifre.length < 4;

  return devices.filter((d) => {
    if (numeroCorto) {
      return (
        String(d.larghezza ?? "") === soloCifre ||
        d.contratto === soloCifre ||
        d.codice.includes(soloCifre) ||
        pieghe(d.modello).includes(soloCifre)
      );
    }
    if (soloCifre && (d.telefono ?? "").replace(/\D/g, "").includes(soloCifre)) return true;
    const hay = pieghe(
      [
        d.codice,
        d.marca,
        d.modello,
        d.categoria,
        d.sottocategoria,
        d.cliente,
        d.telefono,
        d.contratto,
        d.larghezza,
      ]
        .filter((v) => v != null && v !== "")
        .join(" ")
    );
    if (SIGLA.test(q)) return hay.includes(q);
    return matchesQuery(hay, q);
  });
}

/**
 * Nome del file: il numero di contratto per primo, così nella cartella i
 * documenti restano in ordine e contratto e restituzione stanno vicini.
 */
export function nomeFileDocumento(
  tipo: "consegna" | "restituzione",
  numeroContratto: string | null | undefined,
  codice: string
): string {
  // Il numero si può correggere a mano: fuori i caratteri vietati nei nomi.
  const pulito = (s: string) => s.replace(/[^\p{L}\p{N} _.-]+/gu, "-").trim().slice(0, 60);
  return `${[
    pulito(numeroContratto ?? ""),
    tipo === "consegna" ? "Contratto di noleggio" : "Restituzione",
    pulito(codice),
  ]
    .filter(Boolean)
    .join(" - ")}.pdf`;
}
