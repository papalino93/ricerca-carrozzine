import "server-only";
import { creaFila } from "./fila";
import { readSheet, SheetConflictError, writeSheet } from "./sheets";

const TAB = "Contatori";
const HEADER = ["Chiave", "Valore"];
const KEY_NOLEGGIO = "numeroNoleggio";
const KEY_COMMESSA = "numeroCommessa";
const KEY_FIDELITY = "numeroFidelity";
const KEY_MATRICOLA_ASL = "matricolaAsl";

const inFila = creaFila();

export interface NumeriAssegnati {
  massimo?: number;
  occupati?: ReadonlySet<number>;
}

// Primo numero progressivo assegnato: i noleggi già in corso prima di questa
// funzione hanno numeri di contratto manuali più bassi (max osservato in
// magazzino ~8150), quindi non c'è rischio di collisione partendo da 10000.
export const START_NOLEGGIO = 10000;

// Le schede commessa cartacee non avevano un numero già assegnato quando
// digitalizzate (campo lasciato in bianco sul modulo): si parte da 1.
const START_COMMESSA = 1;

// Le tessere fedeltà create da qui in poi partono da 1: il prefisso "MC-"
// le distingue subito da quelle importate dal vecchio sistema
// (fedelta.store), che sono numeriche o esadecimali pure e non usano mai
// lettere+trattino — zero rischio di collisione.
const START_FIDELITY = 1;

// Il prossimo numero di matricola ASL da assegnare (comunicato
// dall'operatrice, che fino ad oggi lo ha tenuto a mano su un foglio
// Excel): da qui in poi lo assegna l'app, mai più a mano.
const START_MATRICOLA_ASL = 5236;

// I fascicoli plantari ripartono da 1 ogni anno solare (PL-2026-0001,
// PL-2026-0048, poi PL-2027-0001...): la chiave del contatore include
// l'anno, così nextCounter tiene naturalmente una riga per anno nella tab
// "Contatori" invece di dover azzerare manualmente qualcosa a capodanno.
const START_FASCICOLO = 1;

/**
 * Prossimo valore di un contatore condiviso, identificato da `key` (righe
 * multiple nella stessa tab "Contatori", non una tab per contatore).
 *
 * `assegnati` sono i numeri che il chiamante trova già sui documenti veri: se
 * la tab "Contatori" è rimasta indietro — riga cancellata, backup
 * ripristinato, valore corretto a mano — si riparte dopo `massimo` invece di
 * assegnare una seconda volta un numero esistente. `occupati` sono invece
 * numeri scritti a mano, da saltare senza farsi trascinare in avanti da un
 * eventuale refuso.
 *
 * La fila mette in ordine le richieste della stessa istanza del server; fra
 * istanze diverse writeSheet si accorge se il valore è cambiato e si riprova.
 * Google Sheets non offre transazioni, quindi resta scoperto l'istante fra
 * quel controllo e la scrittura. Rischio accettato: un solo punto vendita,
 * poche conferme al giorno.
 */
function nextCounter(key: string, start: number, assegnati: NumeriAssegnati = {}): Promise<string> {
  return inFila(async () => {
    for (let tentativo = 1; ; tentativo++) {
      try {
        return await incrementa(key, start, assegnati);
      } catch (err) {
        // Un'altra istanza del server ha preso il numero nello stesso
        // momento: si rilegge il contatore e si prende il successivo.
        if (tentativo >= 5 || !(err instanceof SheetConflictError)) throw err;
      }
    }
  });
}

async function incrementa(key: string, start: number, { massimo = 0, occupati }: NumeriAssegnati): Promise<string> {
  const rows = await readSheet(TAB);
  const body = rows.slice(1).filter((row) => row.length > 0 && row[0]);
  const idx = body.findIndex((row) => row[0] === key);
  let base = start - 1;
  if (idx >= 0) {
    const current = Number(body[idx][1]);
    // Un valore non numerico (refuso digitato a mano nel foglio) NON deve
    // far ripartire il contatore da zero in silenzio: riassegnerebbe un
    // numero già usato da un altro noleggio/commessa/fascicolo/tessera.
    // Meglio bloccarsi rumorosamente e farlo correggere a mano.
    if (!Number.isFinite(current)) {
      throw new Error(
        `Il contatore "${key}" nel foglio Contatori ha un valore non numerico ("${body[idx][1]}"): correggilo a mano prima di continuare.`
      );
    }
    base = Math.max(current, start - 1);
  }
  let next = Math.max(base, massimo) + 1;
  while (occupati?.has(next)) next++;
  const nextRow = [key, String(next)];
  if (idx >= 0) body[idx] = nextRow;
  else body.push(nextRow);
  await writeSheet(TAB, [HEADER, ...body]);
  return String(next);
}

/** I numeri già presenti sui documenti, ignorando celle vuote o con altro testo. */
function numeriInteri(valori: (string | null)[]): Set<number> {
  return new Set(valori.filter((v): v is string => /^\s*\d+\s*$/.test(v ?? "")).map(Number));
}

/** Numero progressivo di noleggio, condiviso da tutti i dispositivi (non
 * riparte da 1 per categoria/dispositivo) — sostituisce il numero di
 * contratto digitato a mano dall'operatore. */
export async function nextNumeroNoleggio(inUso: (string | null)[] = []): Promise<string> {
  return nextCounter(KEY_NOLEGGIO, START_NOLEGGIO, { occupati: numeriInteri(inUso) });
}

/** Il numero che prenderebbe il prossimo noleggio, senza assegnarlo. */
export async function prossimoNumeroNoleggio(inUso: (string | null)[] = []): Promise<number> {
  const valore = Number((await readSheet(TAB)).slice(1).find((r) => r[0] === KEY_NOLEGGIO)?.[1]);
  const occupati = numeriInteri(inUso);
  let next = Math.max(Number.isFinite(valore) ? valore : 0, START_NOLEGGIO - 1) + 1;
  while (occupati.has(next)) next++;
  return next;
}

/** Il prossimo noleggio riparte da START_NOLEGGIO (vedi numerazione.ts). */
export async function azzeraNumeroNoleggio(): Promise<void> {
  await inFila(async () => {
    const body = (await readSheet(TAB)).slice(1).filter((row) => row.length > 0 && row[0] && row[0] !== KEY_NOLEGGIO);
    await writeSheet(TAB, [HEADER, ...body, [KEY_NOLEGGIO, String(START_NOLEGGIO - 1)]]);
  });
}

/** Numero progressivo di scheda commessa (vedi commesse.ts). */
export async function nextNumeroCommessa(): Promise<string> {
  return nextCounter(KEY_COMMESSA, START_COMMESSA);
}

/** Numero di tessera fedeltà per una nuova iscrizione: assegnato
 * dall'app, mai digitato dall'operatore, per garantirne l'unicità. */
export async function nextNumeroFidelity(inUso: (string | null)[] = []): Promise<string> {
  // Solo le tessere nate qui ("MC-000123"): quelle importate dal vecchio
  // sistema hanno numeri loro.
  const occupati = numeriInteri(inUso.map((t) => /^MC-(\d+)$/i.exec(t?.trim() ?? "")?.[1] ?? null));
  const n = await nextCounter(KEY_FIDELITY, START_FIDELITY, { occupati });
  return `MC-${n.padStart(6, "0")}`;
}

/** Numero progressivo di fascicolazione plantare (es. PL-2026-0001), assegnato
 * dall'app: mai digitato dall'operatore, evita sia i duplicati sia una
 * numerazione manuale da tenere a mente. */
export async function nextNumeroFascicolo(anno: number, massimo = 0): Promise<string> {
  const n = await nextCounter(`numeroFascicolo:${anno}`, START_FASCICOLO, { massimo });
  return `PL-${anno}-${n.padStart(4, "0")}`;
}

/**
 * Solo la parte progressiva della matricola ASL (riparte da 5236, vedi
 * START_MATRICOLA_ASL): il resto — il codice fisso "221" di Medical Center,
 * il numero di autorizzazione ASL e la sua data — si aggiunge in
 * generaMatricolaAsl (fascicoli.ts).
 */
export async function nextMatricolaAslProgressivo(assegnati?: NumeriAssegnati): Promise<string> {
  return nextCounter(KEY_MATRICOLA_ASL, START_MATRICOLA_ASL, assegnati);
}
