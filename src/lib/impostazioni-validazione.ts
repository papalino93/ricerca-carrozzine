import "server-only";
import { NextRequest, NextResponse } from "next/server";

/**
 * Controlli comuni alle API di Impostazioni.
 *
 * Il corpo di una richiesta è testo qualunque: dichiararlo "as { nome:
 * string }" non lo rende una stringa, e un campo mancante arrivava fino al
 * `.trim()` di turno restituendo all'operatore "Cannot read properties of
 * undefined". Qui ogni valore si controlla una volta, con un messaggio in
 * italiano che dice cosa correggere.
 */

/** Errore causato da ciò che è stato inviato (400), da tenere distinto da
 * un guasto nostro o di Google (500): solo il primo si risolve correggendo
 * il campo. */
export class DatiNonValidi extends Error {}

export async function leggiCorpo(req: NextRequest): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new DatiNonValidi("Richiesta non valida: ricarica la pagina e riprova.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new DatiNonValidi("Richiesta non valida: ricarica la pagina e riprova.");
  }
  return body as Record<string, unknown>;
}

/** Testo su una riga sola: spazi doppi e a capo diventano uno spazio, così
 * "Carrozzine " e "Carrozzine" non finiscono per essere due voci diverse. */
export function rigaDiTesto(
  valore: unknown,
  etichetta: string,
  { max = 80, obbligatorio = true }: { max?: number; obbligatorio?: boolean } = {}
): string {
  if (valore != null && typeof valore !== "string") {
    throw new DatiNonValidi(`${etichetta}: valore non valido.`);
  }
  const pulito = (valore ?? "").replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
  if (!pulito && obbligatorio) throw new DatiNonValidi(`${etichetta}: campo obbligatorio.`);
  if (pulito.length > max) throw new DatiNonValidi(`${etichetta}: massimo ${max} caratteri.`);
  return pulito;
}

/** Nome di una voce che esiste già, da ritrovare e non da creare: si prende
 * com'è. Le regole di rigaDiTesto valgono per i nomi nuovi, ma una voce
 * scritta a mano nel foglio (lunga, con due spazi) deve potersi comunque
 * modificare o togliere. */
export function nomeEsistente(valore: unknown, etichetta: string): string {
  if (typeof valore !== "string" || !valore.trim()) throw new DatiNonValidi(`${etichetta}: campo obbligatorio.`);
  return valore.trim();
}

/** Cifra in euro già numerica (la virgola la interpreta il modulo a
 * schermo): null se assente, arrotondata al centesimo. */
export function euro(
  valore: unknown,
  etichetta: string,
  { consentiZero = false }: { consentiZero?: boolean } = {}
): number | null {
  if (valore == null || valore === "") return null;
  const n = typeof valore === "number" ? valore : Number(valore);
  if (!Number.isFinite(n) || n < 0 || n > 100_000) {
    throw new DatiNonValidi(`${etichetta}: importo non valido (esempio: 12,50).`);
  }
  const arrotondato = Math.round(n * 100) / 100;
  if (arrotondato === 0 && !consentiZero) {
    throw new DatiNonValidi(`${etichetta}: l'importo deve essere maggiore di zero.`);
  }
  return arrotondato;
}

export function rispostaErrore(err: unknown): NextResponse {
  return NextResponse.json(
    { error: (err as Error).message || "Operazione non riuscita" },
    { status: err instanceof DatiNonValidi ? 400 : 500 }
  );
}
