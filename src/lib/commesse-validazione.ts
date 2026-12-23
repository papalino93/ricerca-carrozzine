import type { CommessaRecord } from "./commesse-types";
import { todayIso } from "./dates";
import { fmtDate, parseImporto } from "./commesse-form";

/**
 * Controllo di quello che arriva a /api/commesse prima che finisca nel
 * foglio. Passano solo i campi previsti, ciascuno col suo tipo: `numero`,
 * `creata` e soprattutto `puntiAssegnati` (che regola l'accredito dei punti
 * fedeltà) li decide soltanto il server.
 */

/** Errore da mostrare così com'è a chi sta usando il gestionale. */
export class ErroreCommessa extends Error {
  constructor(
    message: string,
    readonly status: number = 400
  ) {
    super(message);
  }
}

export type CampiCommessa = Omit<CommessaRecord, "numero" | "stato" | "creata" | "puntiAssegnati">;
export type PatchCommessa = Partial<CampiCommessa & Pick<CommessaRecord, "stato">>;

const TESTI = {
  cliente: ["Cliente", 200],
  indirizzo: ["Indirizzo", 300],
  telefono: ["Telefono", 100],
  cellulare: ["Cellulare", 100],
  operatore: ["Operatore", 100],
  fornitore: ["Fornitore", 200],
  numeroOrdineCliente: ["N. ordine cliente", 100],
  richiesteParticolari: ["Cosa ordina il cliente", 5000],
  noteChiusura: ["Note di chiusura", 5000],
} as const satisfies Partial<Record<keyof CampiCommessa, readonly [string, number]>>;

const DATE = {
  dataOrdine: "Data ordine",
  consegnaPrevista: "Consegna prevista",
  prontaIl: "Avvisato il",
  ritirataIl: "Ritirato il",
} as const satisfies Partial<Record<keyof CampiCommessa, string>>;

const IMPORTI = {
  acconto: "Acconto",
  saldo: "Prezzo da saldare",
} as const satisfies Partial<Record<keyof CampiCommessa, string>>;

const SCELTE = [
  "vendita",
  "riparazione",
  "richiestaMedica",
  "documentazione",
  "documentazioneDiagnostica",
  "altro",
] as const satisfies readonly (keyof CampiCommessa)[];

function leggiTesto(v: unknown, etichetta: string, max: number): string | null {
  if (v == null) return null;
  if (typeof v !== "string") throw new ErroreCommessa(`${etichetta}: valore non valido`);
  const testo = v.trim();
  if (testo.length > max) throw new ErroreCommessa(`${etichetta}: testo troppo lungo (massimo ${max} caratteri)`);
  return testo || null;
}

function leggiData(v: unknown, etichetta: string): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = new Date(`${v}T00:00:00Z`);
    // Il confronto scarta anche le date che non esistono, come il 31 febbraio
    // (che Date farebbe scivolare a marzo). L'anno: un "0026" digitato in
    // fretta nel campo data è formalmente valido.
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v >= "2000-01-01" && v < "2100-01-01") {
      return v;
    }
    throw new ErroreCommessa(`${etichetta}: ${fmtDate(v)} non è una data valida`);
  }
  throw new ErroreCommessa(`${etichetta}: data non valida`);
}

function leggiImporto(v: unknown, etichetta: string): number | null {
  if (v == null) return null;
  const n = typeof v === "number" || typeof v === "string" ? parseImporto(String(v)) : "errore";
  if (n === "errore") throw new ErroreCommessa(`${etichetta}: importo non valido`);
  return n;
}

/** Tiene solo i campi presenti nella richiesta e previsti dalla scheda. */
export function leggiPatch(body: unknown): PatchCommessa {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ErroreCommessa("Richiesta non valida");
  const dati = body as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const [campo, [etichetta, max]] of Object.entries(TESTI)) {
    if (campo in dati) patch[campo] = leggiTesto(dati[campo], etichetta, max);
  }
  for (const [campo, etichetta] of Object.entries(DATE)) {
    if (campo in dati) patch[campo] = leggiData(dati[campo], etichetta);
  }
  for (const [campo, etichetta] of Object.entries(IMPORTI)) {
    if (campo in dati) patch[campo] = leggiImporto(dati[campo], etichetta);
  }
  for (const campo of SCELTE) {
    if (campo in dati) patch[campo] = dati[campo] === true;
  }
  if ("controlloFinale" in dati) {
    const v = dati.controlloFinale;
    if (v !== null && v !== "ok" && v !== "problema") throw new ErroreCommessa("Controllo finale: valore non valido");
    patch.controlloFinale = v;
  }
  if ("stato" in dati) {
    const v = dati.stato;
    if (v !== "in_lavorazione" && v !== "pronta" && v !== "ritirata") throw new ErroreCommessa("Stato non valido");
    patch.stato = v;
  }
  if ("cliente" in patch && !patch.cliente) throw new ErroreCommessa("Il nome del cliente è obbligatorio");
  return patch as PatchCommessa;
}

export function leggiNuova(body: unknown): CampiCommessa {
  const dati = leggiPatch(body);
  if (!dati.cliente) throw new ErroreCommessa("Il nome del cliente è obbligatorio");
  if (!dati.telefono && !dati.cellulare) throw new ErroreCommessa("Serve almeno un telefono o un cellulare");
  return {
    cliente: dati.cliente,
    indirizzo: dati.indirizzo ?? null,
    telefono: dati.telefono ?? null,
    cellulare: dati.cellulare ?? null,
    vendita: dati.vendita ?? false,
    riparazione: dati.riparazione ?? false,
    operatore: dati.operatore ?? null,
    fornitore: dati.fornitore ?? null,
    numeroOrdineCliente: dati.numeroOrdineCliente ?? null,
    richiesteParticolari: dati.richiesteParticolari ?? null,
    dataOrdine: dati.dataOrdine ?? todayIso(),
    consegnaPrevista: dati.consegnaPrevista ?? null,
    acconto: dati.acconto ?? null,
    saldo: dati.saldo ?? null,
    richiestaMedica: dati.richiestaMedica ?? false,
    documentazione: dati.documentazione ?? false,
    documentazioneDiagnostica: dati.documentazioneDiagnostica ?? false,
    altro: dati.altro ?? false,
    controlloFinale: dati.controlloFinale ?? null,
    noteChiusura: dati.noteChiusura ?? null,
    prontaIl: dati.prontaIl ?? null,
    ritirataIl: dati.ritirataIl ?? null,
  };
}
