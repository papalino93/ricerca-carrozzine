// Righe "leggere" delle fascicolazioni per dashboard, archivio e nuova
// fascicolazione. Niente "server-only": le usano sia le pagine (per
// prepararle) sia i componenti client (per filtrarle e mostrarle).
//
// Perché non passare direttamente FascicoloRecord: ogni proprietà data a un
// componente client finisce per intero nel sorgente della pagina. Un elenco
// di nomi e stati non ha bisogno di anamnesi, allergie ed esami del piede di
// tutti i clienti: qui restano solo i campi che si vedono davvero.

import type { ClientRecord } from "./clients";
import {
  calcolaCompletamento,
  FASCICOLO_STATO_OPTIONS,
  SEZIONI_FASCICOLO,
  type FascicoloRecord,
  type FascicoloStato,
  type SezioneFascicolo,
} from "./fascicoli-types";
import { matchesQuery } from "./search-match";

export interface FascicoloRiga {
  numero: string;
  clienteNome: string;
  clienteCF: string | null;
  commessa: string | null;
  stato: FascicoloStato;
  tipoDispositivo: string;
  operatore: string | null;
  dataCreazione: string;
  ultimaModifica: string;
  asl: boolean;
  /** Sezioni ancora da compilare perché la fascicolazione risulti
   * "Completa" (stesse regole di deriveStatoAttivo). Vuoto se lo è già. */
  mancanti: string[];
}

export interface ClienteRiga {
  nome: string;
  codiceFiscale: string | null;
  telefono: string | null;
  cellulare: string | null;
}

export const STATI_DA_COMPLETARE: FascicoloStato[] = ["bozza", "in_lavorazione"];

export function isDaCompletare(f: Pick<FascicoloRiga, "stato">): boolean {
  return STATI_DA_COMPLETARE.includes(f.stato);
}

const SEZIONI_PER_COMPLETA: SezioneFascicolo[] = ["anamnesi", "esamePiede", "prescrizione"];

export function toFascicoloRiga(f: FascicoloRecord): FascicoloRiga {
  const fatto = calcolaCompletamento(f);
  return {
    numero: f.numero,
    clienteNome: f.clienteNome,
    clienteCF: f.clienteCF,
    commessa: f.commessa,
    stato: f.stato,
    tipoDispositivo: f.tipoDispositivo,
    operatore: f.operatore,
    dataCreazione: f.dataCreazione,
    ultimaModifica: f.ultimaModifica,
    asl: Boolean(f.contenuto.prescrizione.praticaAsl),
    mancanti: isDaCompletare(f)
      ? SEZIONI_FASCICOLO.filter((s) => SEZIONI_PER_COMPLETA.includes(s.key) && !fatto[s.key]).map((s) => s.label)
      : [],
  };
}

export function toClienteRiga(c: ClientRecord): ClienteRiga {
  return { nome: c.nome, codiceFiscale: c.codiceFiscale, telefono: c.telefono, cellulare: c.cellulare };
}

/** Tiene solo gli stati riconosciuti di un parametro "?stato=a,b": un valore
 * sbagliato (link vecchio, refuso) attiverebbe un filtro invisibile che
 * nasconde tutto senza nessun pulsante acceso a spiegarlo. */
export function statiDaParametro(valore: string | null): FascicoloStato[] {
  const validi = new Set((valore ?? "").split(",").map((s) => s.trim()));
  return FASCICOLO_STATO_OPTIONS.map((o) => o.key).filter((k) => validi.has(k));
}

/* ---------- Date ---------- */

const GIORNO_ROMA = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" });

/** Giorno italiano (yyyy-mm-dd) di un timestamp, "" se manca o non è
 * leggibile: una sola riga del foglio con la data vuota o corretta a mano
 * non deve mandare in errore l'intera pagina. */
export function giornoLocale(iso: string): string {
  const d = new Date(iso);
  return iso && !Number.isNaN(d.getTime()) ? GIORNO_ROMA.format(d) : "";
}

export function annoLocale(iso: string): string {
  return giornoLocale(iso).slice(0, 4);
}

export function fmtGiorno(iso: string): string {
  const [y, m, d] = giornoLocale(iso).split("-");
  return d ? `${d}/${m}/${y}` : "—";
}

/** "oggi", "ieri", "5 giorni fa", poi la data per esteso. */
export function fmtQuando(iso: string, oggi: string): string {
  const giorno = giornoLocale(iso);
  if (!giorno) return "in data sconosciuta";
  const giorni = Math.round((Date.parse(oggi) - Date.parse(giorno)) / 86_400_000);
  if (giorni === 0) return "oggi";
  if (giorni === 1) return "ieri";
  if (giorni > 1 && giorni <= 30) return `${giorni} giorni fa`;
  return `il ${fmtGiorno(iso)}`;
}

/* ---------- Ricerca ---------- */

/** Minuscole, senza accenti e con spazi/apostrofi uniformati: "Niccolo"
 * deve trovare "Niccolò" e "D’Angelo" equivale a "D'Angelo". */
export function normalizzaTesto(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’`´]/g, "'")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/** Ricerca tollerante ai refusi sui nomi ma ESATTA su ciò che contiene
 * cifre: con la tolleranza anche sui numeri, cercare la commessa "2026-014"
 * trovava pure 2026-010, 2026-018, 2027-014… */
export function cercaNeiCampi(campi: (string | null | undefined)[], query: string): boolean {
  const q = normalizzaTesto(query);
  if (!q) return true;
  const testi = campi.filter((c): c is string => Boolean(c)).map(normalizzaTesto);
  const testo = testi.join(" | ");
  // Un telefono si scrive con o senza spazi: "3331234567" = "333 1234567".
  const compatto = testi.map((t) => t.replace(/\s/g, "")).join("|");
  if (/^[\d\s+]+$/.test(q) && compatto.includes(q.replace(/\s/g, ""))) return true;
  return q
    .split(" ")
    .every((t) => (/\d/.test(t) ? testo.includes(t) || compatto.includes(t) : matchesQuery(testo, t)));
}

/** Prima chi contiene davvero il testo cercato, poi i risultati "simili". */
export function ordinaPerPertinenza<T>(righe: T[], query: string, testo: (r: T) => string): T[] {
  const q = normalizzaTesto(query);
  const punteggio = (r: T) => {
    const t = normalizzaTesto(testo(r));
    return t.startsWith(q) ? 0 : t.includes(q) ? 1 : 2;
  };
  return [...righe].sort((a, b) => punteggio(a) - punteggio(b));
}

/** Stessa regola di normalizeName in clients.ts (che è "server-only"): è
 * così che il server decide se due nomi sono lo stesso cliente. */
export function stessoCliente(a: string, b: string): boolean {
  const n = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return n(a) === n(b);
}
