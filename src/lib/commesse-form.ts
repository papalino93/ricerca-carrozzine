import { localDateFromIso, todayIso } from "./dates";
import { readJson } from "./fetch-json";
import { parseNumero } from "./importo";
import { matchesQuery } from "./search-match";
import type { CommessaRecord } from "./commesse-types";

/**
 * Motore condiviso fra Banco (`CommesseBanco.tsx`), Amministrazione
 * (`CommesseClient.tsx`) e stampa (`CommessaDocument.tsx`): stesso parsing
 * importi, stesso formato di date/euro, stessa ricerca, stesse chiamate a
 * `/api/commesse`. Le due viste restano diverse (campi mostrati, ordine,
 * azioni), ma non devono reimplementare ciascuna la logica che sta sotto.
 */

/** Oltre questa cifra è quasi certamente un errore di battitura (una virgola
 * dimenticata, un numero di telefono finito nel campo sbagliato). */
export const IMPORTO_MASSIMO = 100_000;

/** Legge un importo scritto dall'operatore: accetta virgola o punto, le
 * migliaia ("1.234,50") e il simbolo €. Arrotonda al centesimo. */
export function parseImporto(v: string): number | null | "errore" {
  if (v.trim() === "") return null;
  const n = parseNumero(v);
  if (n == null || n < 0 || n > IMPORTO_MASSIMO) return "errore";
  return Math.round(n * 100) / 100;
}

export function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const giorno = iso.includes("T") && !Number.isNaN(Date.parse(iso)) ? localDateFromIso(iso) : iso.slice(0, 10);
  const [y, m, d] = giorno.split("-");
  // Stringa non interpretabile come data (es. un valore sporco lasciato da
  // un test): meglio vuota che stampata così com'è.
  if (!y || !m || !d) return "—";
  return `${d}/${m}/${y}`;
}

/** "1.450,00 €": con il punto delle migliaia anche sulle quattro cifre. */
export function fmtEuro(n: number | null): string {
  if (n == null) return "—";
  const [interi, decimali] = n.toFixed(2).split(".");
  return `${interi.replace(/\B(?=(\d{3})+$)/g, ".")},${decimali} €`;
}

/** Lo stesso importo come lo si scriverebbe in un campo: "35", "120,50". */
export function importoPerCampo(n: number | null): string {
  if (n == null) return "";
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ",");
}

/** Oltre quanti giorni senza novità una commessa va ripresa in mano:
 * sollecitare il fornitore, o richiamare il cliente che non è passato.
 * Stesse soglie di "Da tenere d'occhio" (ORDINATA_FERMA_GG e
 * AVVISATA_FERMA_GG in watchlist.ts): vanno cambiate insieme. */
export const FERMA_GG = { in_lavorazione: 14, pronta: 7 } as const;

/** Giorni dall'ultimo passo della commessa (ordine, o avviso al cliente).
 * null se è chiusa o se la data non c'è. */
export function giorniFerma(c: CommessaRecord): number | null {
  if (c.stato === "ritirata") return null;
  const da =
    (c.stato === "pronta" ? c.prontaIl : null) || c.dataOrdine || (c.creata ? localDateFromIsoSicura(c.creata) : null);
  if (!da) return null;
  const ms = Date.parse(`${todayIso()}T00:00:00Z`) - Date.parse(`${da.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(ms) ? null : Math.max(0, Math.round(ms / 86_400_000));
}

function localDateFromIsoSicura(iso: string): string | null {
  return Number.isNaN(Date.parse(iso)) ? null : localDateFromIso(iso);
}

export function isFerma(c: CommessaRecord): boolean {
  return c.stato !== "ritirata" && (giorniFerma(c) ?? 0) > FERMA_GG[c.stato];
}

/** "oggi", "ieri", "12 giorni fa". */
export function fmtGiorniFa(giorni: number): string {
  return giorni === 0 ? "oggi" : giorni === 1 ? "ieri" : `${giorni} giorni fa`;
}

export function tipoCommessa(c: Pick<CommessaRecord, "vendita" | "riparazione">): string | null {
  return [c.vendita && "Vendita", c.riparazione && "Riparazione"].filter(Boolean).join(" + ") || null;
}

export function hrefStampa(numero: string): string {
  return `/api/documento-commessa?numero=${encodeURIComponent(numero)}`;
}

/** Numero da comporre: solo cifre e "+" iniziale. */
export function hrefTelefono(telefono: string): string | null {
  // Un campo può contenere due numeri ("055 123456 / 333 1234567"): si
  // compone il primo.
  const primo = telefono.split(/[/;,]|\s-\s/)[0].replace(/(?!^\+)[^\d]/g, "");
  return primo.replace(/\D/g, "").length >= 5 ? `tel:${primo}` : null;
}

const semplice = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Ricerca nell'elenco, uguale nelle due viste.
 *
 * - Un numero di scheda esatto vince su tutto: i link diretti dalla home
 *   passano il numero, e non deve mescolarsi con quelli vicini.
 * - Una ricerca di sole cifre confronta numero e telefoni senza spazi né
 *   trattini e senza tolleranza ai refusi: un telefono "quasi uguale" è
 *   quello di un'altra persona.
 * - Il resto cerca per cliente (con tolleranza) e dentro a cosa ha ordinato.
 */
export function cercaCommesse(
  commesse: CommessaRecord[],
  query: string,
  { conFornitore = false }: { conFornitore?: boolean } = {}
): CommessaRecord[] {
  const q = semplice(query.trim());
  if (!q) return commesse;
  const esatte = commesse.filter((c) => c.numero.toLowerCase() === q.replace(/^n\.?\s*/, ""));
  if (esatte.length) return esatte;
  if (/^[\d\s+./-]+$/.test(q)) {
    const cifre = q.replace(/\D/g, "");
    if (!cifre) return [];
    return commesse.filter(
      (c) =>
        c.numero.startsWith(cifre) ||
        [c.telefono, c.cellulare, conFornitore ? c.numeroOrdineCliente : null].some((t) =>
          t?.replace(/\D/g, "").includes(cifre)
        )
    );
  }
  return commesse.filter((c) => {
    const chi = [c.cliente, c.telefono, c.cellulare, ...(conFornitore ? [c.fornitore, c.numeroOrdineCliente] : [])]
      .filter(Boolean)
      .join(" ");
    return matchesQuery(semplice(chi), q) || semplice(c.richiesteParticolari ?? "").includes(q);
  });
}

const STEP_ORDER: CommessaRecord["stato"][] = ["in_lavorazione", "pronta", "ritirata"];
const STEP_LABELS = ["Ordinata", "Avvisata", "Ritirata"];

/** Le 3 tappe del ciclo di vita di una commessa, per un indicatore di
 * avanzamento sola lettura: dice dov'è arrivata la scheda, non impone un
 * ordine di compilazione né blocca nulla — stesso spirito libero già
 * scelto per le tab dei Fascicoli Plantari. */
export function commessaSteps(stato: CommessaRecord["stato"]): { label: string; className: string }[] {
  const idx = STEP_ORDER.indexOf(stato);
  return STEP_ORDER.map((_, i) => ({
    label: STEP_LABELS[i],
    className: i < idx ? "done" : i === idx ? (idx === STEP_ORDER.length - 1 ? "done" : "current") : "",
  }));
}

interface CommesseResponse {
  commessa: CommessaRecord;
  /** La stessa identica commessa era già stata salvata un attimo prima (es.
   * connessione caduta dopo l'invio e secondo tentativo): non è stata
   * registrata due volte. */
  giaPresente?: boolean;
  commesse: CommessaRecord[];
}

interface CommesseListResponse {
  commesse: CommessaRecord[];
}

export async function listCommesseRequest(): Promise<CommesseListResponse> {
  const res = await fetch("/api/commesse", { cache: "no-store" });
  const body = await readJson(res);
  if (!res.ok || !Array.isArray(body.commesse)) throw new Error(body.error || "Elenco non disponibile");
  return body as CommesseListResponse;
}

export async function createCommessaRequest(
  payload: Record<string, unknown>
): Promise<CommesseResponse> {
  const res = await fetch("/api/commesse", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await readJson(res);
  if (!res.ok) throw new Error(body.error || "Creazione non riuscita");
  return body as CommesseResponse;
}

export async function patchCommessaRequest(
  numero: string,
  patch: Record<string, unknown>
): Promise<CommesseListResponse> {
  const res = await fetch("/api/commesse", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ numero, ...patch }),
  });
  const body = await readJson(res);
  if (!res.ok) throw new Error(body.error || "Modifica non riuscita");
  return body as CommesseListResponse;
}

export async function deleteCommessaRequest(numero: string): Promise<CommesseListResponse> {
  const res = await fetch(`/api/commesse?numero=${encodeURIComponent(numero)}`, { method: "DELETE" });
  const body = await readJson(res);
  if (!res.ok) throw new Error(body.error || "Eliminazione non riuscita");
  return body as CommesseListResponse;
}
