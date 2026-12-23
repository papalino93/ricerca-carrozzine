import "server-only";
import { DatiNonValidi } from "./impostazioni-validazione";
import { parseNumero } from "./importo";
import { readSheet, writeSheet } from "./sheets";
import { type Tariffa } from "./tariffe-types";

export type { Tariffa, TariffaUnita } from "./tariffe-types";
export { findTariffa, fmtTariffa } from "./tariffe-types";

const TAB = "Tariffe";
const HEADER = ["Categoria", "Sottocategoria", "Importo", "Unita", "Nota", "CostoConsegna"];

// Tariffario fornito dall'utente ("TARIFFE NOLEGGIO DAL 01/03/2026"): usato
// solo per popolare la tab la prima volta che viene letta vuota, così non
// deve ridigitare a mano una ventina di righe già note. Modificabile/
// cancellabile liberamente da Impostazioni → Tariffe una volta importato.
const DEFAULT_TARIFFE: Tariffa[] = [
  { categoria: "Carrozzine", sottocategoria: null, importo: 3.5, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Carrozzine", sottocategoria: "Elettrica", importo: 8, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Rollatori", sottocategoria: null, importo: 2.5, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Stampelle", sottocategoria: null, importo: 1, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Aste per flebo", sottocategoria: null, importo: 1.5, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Deambulatori ascellari", sottocategoria: null, importo: 2.5, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Elettromedicali vari", sottocategoria: "Elettrostimolatore", importo: 3.5, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Elettromedicali vari", sottocategoria: "Ultrasuono", importo: 3.5, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Magnetoterapia", sottocategoria: null, importo: 6, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Magnetoterapia", sottocategoria: "Con cuscino 40x40", importo: 7, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Magnetoterapia", sottocategoria: "Con materasso", importo: 8, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Kinetek", sottocategoria: null, importo: 85, unita: "settimana", nota: null, costoConsegna: null },
  // La vecchia nota libera "+ ritiro e consegna 20/30€" è sostituita dal
  // campo strutturato sotto: l'operatore imposta qui il valore esatto da
  // Impostazioni → Tariffe, l'importo fisso non era ricavabile da un range.
  { categoria: "Letti", sottocategoria: null, importo: 3, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Alzamalati", sottocategoria: null, importo: 2, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Sollevatori", sottocategoria: "Idraulico", importo: 3.5, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Sollevatori", sottocategoria: "Elettrico", importo: 5.5, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Sponde", sottocategoria: null, importo: 2.5, unita: "giorno", nota: null, costoConsegna: null },
  { categoria: "Compressori", sottocategoria: null, importo: 1.5, unita: "giorno", nota: "+ 35€ materassino", costoConsegna: null },
];

function toTariffa(row: string[]): Tariffa | null {
  const [categoria, sottocategoria, importo, unita, nota, costoConsegna] = row;
  if (!categoria) return null;
  return {
    categoria,
    sottocategoria: sottocategoria || null,
    // `Number(importo) || 0` faceva diventare zero una tariffa scritta
    // "12,50": un noleggio gratis senza che nessuno se ne accorgesse.
    importo: parseNumero(importo) ?? 0,
    unita: unita === "settimana" ? "settimana" : "giorno",
    nota: nota || null,
    costoConsegna: parseNumero(costoConsegna),
  };
}

function toRow(t: Tariffa): string[] {
  return [
    t.categoria,
    t.sottocategoria ?? "",
    String(t.importo),
    t.unita,
    t.nota ?? "",
    t.costoConsegna != null ? String(t.costoConsegna) : "",
  ];
}

async function saveAllTariffe(tariffe: Tariffa[]): Promise<void> {
  await writeSheet(TAB, [HEADER, ...tariffe.map(toRow)]);
}

export async function listTariffe(): Promise<Tariffa[]> {
  const rows = await readSheet(TAB);
  // Solo se il foglio non esiste proprio (nessuna riga, nemmeno
  // l'intestazione): un foglio con la sola intestazione significa che le
  // tariffe sono state eliminate di proposito, e riscriverci dentro i valori
  // predefiniti le farebbe ricomparire tutte al primo ricaricamento.
  if (rows.length === 0) {
    await saveAllTariffe(DEFAULT_TARIFFE);
    return DEFAULT_TARIFFE;
  }
  return rows.slice(1).map(toTariffa).filter((t): t is Tariffa => t !== null);
}

function sameKey(a: { categoria: string; sottocategoria: string | null }, b: { categoria: string; sottocategoria: string | null }): boolean {
  return (
    a.categoria.trim().toLowerCase() === b.categoria.trim().toLowerCase() &&
    (a.sottocategoria ?? "").trim().toLowerCase() === (b.sottocategoria ?? "").trim().toLowerCase()
  );
}

/** Aggiunge una tariffa, o sostituisce quella esistente con la stessa coppia categoria/sottocategoria. */
export async function upsertTariffa(t: Tariffa): Promise<Tariffa[]> {
  if (!t.categoria.trim()) throw new DatiNonValidi("La categoria è obbligatoria");
  if (!(t.importo > 0)) throw new DatiNonValidi("L'importo deve essere maggiore di zero");
  const tariffe = await listTariffe();
  const idx = tariffe.findIndex((x) => sameKey(x, t));
  if (idx >= 0) tariffe[idx] = t;
  else tariffe.push(t);
  await saveAllTariffe(tariffe);
  return tariffe;
}

/** Segue la tariffa dedicata di una sottocategoria quando questa viene
 * rinominata da Impostazioni → Categorie (vedi renameSottocategoria in
 * sottocategorie.ts). Se non esiste una tariffa per quella sottocategoria
 * non fa nulla: non tutte le sottocategorie ne hanno una. */
export async function renameTariffaSottocategoria(
  categoria: string,
  vecchioNome: string,
  nuovoNome: string
): Promise<Tariffa[]> {
  const tariffe = await listTariffe();
  const vecchia = { categoria, sottocategoria: vecchioNome };
  const nuova = { categoria, sottocategoria: nuovoNome.trim() };
  const attuale = tariffe.find((t) => sameKey(t, vecchia));
  if (!attuale) return tariffe;
  // Se il nuovo nome aveva già una tariffa (rimasta senza sottocategoria in
  // elenco), vale quella della voce rinominata: due righe con la stessa
  // chiave farebbero applicare la prima che capita.
  const next = tariffe
    .filter((t) => t === attuale || !sameKey(t, nuova))
    .map((t) => (t === attuale ? { ...t, sottocategoria: nuova.sottocategoria } : t));
  await saveAllTariffe(next);
  return next;
}

export async function removeTariffa(categoria: string, sottocategoria: string | null): Promise<Tariffa[]> {
  const tariffe = await listTariffe();
  const next = tariffe.filter((x) => !sameKey(x, { categoria, sottocategoria }));
  await saveAllTariffe(next);
  return next;
}

const stessaCategoria = (t: Tariffa, categoria: string) =>
  t.categoria.trim().toLowerCase() === categoria.trim().toLowerCase();

/** Elimina in una sola scrittura tutte le tariffe di una categoria, anche
 * quelle di sottocategorie che non sono (più) in elenco. */
export async function removeTariffeDiCategoria(categoria: string): Promise<void> {
  const tariffe = await listTariffe();
  const next = tariffe.filter((t) => !stessaCategoria(t, categoria));
  if (next.length !== tariffe.length) await saveAllTariffe(next);
}

/** Segue il nuovo nome della categoria (vedi PATCH in api/categorie). */
export async function renameCategoriaInTariffe(categoria: string, nuovoNome: string): Promise<void> {
  const tariffe = await listTariffe();
  if (!tariffe.some((t) => stessaCategoria(t, categoria))) return;
  const rinominate = tariffe.map((t) => (stessaCategoria(t, categoria) ? { ...t, categoria: nuovoNome } : t));
  // Il tariffario iniziale contiene anche categorie non ancora in elenco
  // (es. "Rollatori"): se il nuovo nome coincide, valgono le tariffe della
  // categoria rinominata e il doppione si toglie.
  await saveAllTariffe(
    rinominate.filter((t, i) => stessaCategoria(tariffe[i], categoria) || !rinominate.some((x, j) => j !== i && sameKey(x, t)))
  );
}
