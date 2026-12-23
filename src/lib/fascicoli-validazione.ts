// Controlli sul contenuto di una fascicolazione. Niente "server-only": i
// limiti numerici e le date plausibili valgono anche nei campi dell'editor,
// così l'operatore vede il problema mentre scrive e non al salvataggio.

import {
  emptyFasiProduzione,
  emptyFascicoloContenuto,
  type FascicoloContenuto,
  type FaseProduzione,
  type VisitaControllo,
} from "./fascicoli-types";

export class FascicoloValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FascicoloValidationError";
  }
}

export const LIMITI_NUMERICI = {
  altezzaCm: { min: 30, max: 260 },
  pesoKg: { min: 1, max: 350 },
  importo: { min: 0, max: 100_000 },
} as const;

/** Data yyyy-mm-dd esistente e in un secolo sensato. Il limite sull'anno non è
 * pignoleria: digitando "2026" nel campo data il browser passa per 0002, 0020
 * e 0202, tutte date formalmente valide. */
export function dataPlausibile(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const anno = Number(iso.slice(0, 4));
  if (anno < 1900 || anno > 2100) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

type Oggetto = Record<string, unknown>;

function isOggetto(v: unknown): v is Oggetto {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Riporta un valore letto dal foglio (o ricevuto dall'API) alla forma del
 * modello, campo per campo: ciò che manca o è del tipo sbagliato prende il
 * valore del modello, così una fascicolazione salvata prima di aggiungere un
 * campo — anche annidato — si apre invece di mandare in errore la pagina.
 * Le chiavi sconosciute restano: non si buttano via dati che questa versione
 * semplicemente non conosce.
 */
function allinea<T>(modello: T, valore: unknown, chiave = ""): T {
  if (Array.isArray(modello)) return (Array.isArray(valore) ? valore : modello) as T;
  if (isOggetto(modello)) {
    if (!isOggetto(valore)) return modello;
    const out: Oggetto = { ...valore };
    for (const k of Object.keys(modello)) out[k] = allinea(modello[k], valore[k], k);
    return out as T;
  }
  if (modello === null) {
    if (chiave in LIMITI_NUMERICI) {
      const n = typeof valore === "string" && valore.trim() ? Number(valore) : valore;
      return (typeof n === "number" && Number.isFinite(n) ? n : null) as T;
    }
    return (typeof valore === "string" && valore ? valore : null) as T;
  }
  return (typeof valore === typeof modello ? valore : modello) as T;
}

const dita = (v: unknown[]): number[] =>
  [...new Set(v.map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= 5).sort((a, b) => a - b);

function fasi(v: unknown[]): FaseProduzione[] {
  const modelli = emptyFasiProduzione();
  return v
    .filter(isOggetto)
    .map((f, i) => allinea(modelli.find((m) => m.numero === f.numero) ?? { ...modelli[0], numero: i + 1, nome: "", controlli: "" }, f));
}

function visite(v: unknown[]): VisitaControllo[] {
  return v.filter(isOggetto).map((x, i) => allinea<VisitaControllo>({ numero: i + 1, data: null, nota: null }, x));
}

export function normalizzaContenuto(grezzo: unknown): FascicoloContenuto {
  const c = allinea(emptyFascicoloContenuto(), grezzo);
  for (const lato of [c.esamePiede.sinistro, c.esamePiede.destro]) {
    lato.ditaAGriffe = dita(lato.ditaAGriffe);
    lato.sovraccaricoMetatarsali = dita(lato.sovraccaricoMetatarsali);
  }
  c.produzione.fasi = fasi(c.produzione.fasi);
  c.consegna.visiteControllo = visite(c.consegna.visiteControllo);
  return c;
}

/** Tutti i campi data del contenuto, con il nome che l'operatore vede. */
function date(c: FascicoloContenuto): [string, string | null][] {
  return [
    ["Data consenso", c.consensi.dataConsenso],
    ["Data ordine", c.prescrizione.dataOrdine],
    ["Data prescrizione", c.prescrizione.dataPrescrizione],
    ["Data autorizzazione ASL", c.prescrizione.dataAutorizzazioneAsl],
    ["Data inizio lavori", c.produzione.dataInizioLavori],
    ["Data pronta consegna", c.produzione.dataProntaConsegna],
    ["Data 1° appuntamento", c.consegna.dataPrimoAppuntamento],
    ["Data prova/consegna", c.consegna.dataConsegnaPrevista],
    ["Data follow-up", c.consegna.dataFollowUp],
    ...c.consegna.visiteControllo.map((v): [string, string | null] => [`Data della ${v.numero}ª visita`, v.data]),
  ];
}

const SCELTE: Record<string, readonly string[]> = {
  piedePiatto: ["riducibile", "irriducibile"],
  piedeCavo: ["anteriore", "posteriore"],
  pronazione: ["avampiede", "retropiede"],
  alluce: ["valgo", "varo"],
  ginocchio: ["valgo", "varo"],
};

/**
 * Applica al contenuto salvato le sezioni ricevute e controlla il risultato.
 * Le date si controllano solo se cambiate: una data sbagliata già nel foglio
 * non deve impedire di salvare tutto il resto.
 */
export function aggiornaContenuto(
  precedente: FascicoloContenuto,
  patch: Partial<FascicoloContenuto>
): FascicoloContenuto {
  const unito: Oggetto = { ...precedente };
  for (const sezione of Object.keys(emptyFascicoloContenuto()) as (keyof FascicoloContenuto)[]) {
    if (patch[sezione] === undefined) continue;
    if (!isOggetto(patch[sezione])) throw new FascicoloValidationError(`Sezione "${sezione}" non valida.`);
    unito[sezione] = { ...precedente[sezione], ...patch[sezione] };
  }
  const c = normalizzaContenuto(unito);

  const { altezzaCm, pesoKg } = c.anamnesi;
  const { importo } = c.prescrizione;
  const fuori = (v: number | null, k: keyof typeof LIMITI_NUMERICI) =>
    v != null && (v < LIMITI_NUMERICI[k].min || v > LIMITI_NUMERICI[k].max);
  if (fuori(altezzaCm, "altezzaCm")) throw new FascicoloValidationError("Altezza non valida: deve essere tra 30 e 260 cm.");
  if (fuori(pesoKg, "pesoKg")) throw new FascicoloValidationError("Peso non valido: deve essere tra 1 e 350 kg.");
  if (fuori(importo, "importo")) throw new FascicoloValidationError("Importo non valido: deve essere tra 0 e 100.000 €.");

  const giaPresenti = new Set(date(precedente).map(([, v]) => v));
  for (const [nome, valore] of date(c)) {
    if (valore && !giaPresenti.has(valore) && !dataPlausibile(valore)) {
      throw new FascicoloValidationError(`${nome} non valida: controlla giorno, mese e anno.`);
    }
  }

  for (const lato of [c.esamePiede.sinistro, c.esamePiede.destro]) {
    for (const [campo, ammessi] of Object.entries(SCELTE)) {
      const v = (lato as unknown as Oggetto)[campo];
      if (v != null && !ammessi.includes(String(v))) throw new FascicoloValidationError(`Esame del piede: valore "${v}" non ammesso.`);
    }
  }
  const finale = c.produzione.controlloFinale;
  if (finale != null && finale !== "conforme" && finale !== "non_conforme") {
    throw new FascicoloValidationError("Controllo finale non valido.");
  }

  // La firma finisce in un <Image> del PDF, che andrebbe a scaricare
  // qualunque indirizzo gli si passi: si accetta solo un'immagine incorporata.
  const firma = c.consensi.firmaClienteUrl;
  if (firma && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(firma)) {
    throw new FascicoloValidationError("Firma del cliente non valida.");
  }
  return c;
}
