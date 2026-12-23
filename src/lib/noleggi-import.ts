// Import dei noleggi da un file (Excel/CSV): tutta la logica che decide COSA
// cambierebbe, senza leggere né scrivere nulla. Nessuna dipendenza da
// googleapis e nessun "server-only": la usano sia la pagina (per riconoscere
// le colonne) sia l'API (per calcolare l'anteprima e poi, alla conferma,
// ricalcolare la stessa identica cosa sui dati freschi).
//
// Regola di fondo: nel dubbio non si scrive. Una riga che non si capisce
// finisce tra gli errori con una spiegazione, mai "interpretata" in silenzio.

import { STATUS_LABEL, type Device, type DeviceStatus } from "./device-types";
import type { TariffaUnita } from "./tariffe-types";

/* ------------------------------------------------------------------ */
/* Tipi                                                                */
/* ------------------------------------------------------------------ */

/** Una cella del file. `t` dice com'era in Excel: "n" numero, "d" data
 * (già convertita in yyyy-mm-dd), "e" errore di Excel; assente = testo. */
export interface Cella {
  v: string;
  t?: "n" | "d" | "e";
}

export const CAMPI = [
  { key: "codice", label: "Codice ausilio" },
  { key: "categoria", label: "Categoria" },
  { key: "sottocategoria", label: "Sottocategoria" },
  { key: "marca", label: "Marca" },
  { key: "modello", label: "Modello" },
  { key: "larghezza", label: "Larghezza (cm)" },
  { key: "stato", label: "Stato" },
  { key: "cliente", label: "Cliente (nome completo o cognome)" },
  { key: "clienteNome", label: "Nome del cliente (se separato dal cognome)" },
  { key: "telefono", label: "Telefono" },
  { key: "contratto", label: "Numero noleggio / contratto" },
  { key: "dal", label: "Noleggiato dal" },
  { key: "alPrevisto", label: "Rientro previsto" },
  { key: "rientratoIl", label: "Rientrato il (noleggio già finito)" },
  { key: "tariffa", label: "Tariffa" },
  { key: "tariffaUnita", label: "Unità della tariffa (giorno/settimana)" },
  { key: "costoConsegna", label: "Costo di consegna" },
  { key: "note", label: "Note (del noleggio, se è noleggiato)" },
  { key: "notaAusilio", label: "Nota fissa dell'ausilio" },
  { key: "sanificazione", label: "Data sanificazione" },
] as const;

export type CampoImport = (typeof CAMPI)[number]["key"];

export interface RigaImport {
  /** Numero di riga come lo si legge aprendo il file in Excel. */
  riga: number;
  celle: Partial<Record<CampoImport, Cella>>;
}

export type UnitaFile = TariffaUnita | "mese";

export interface OpzioniImport {
  /** Significato dato a mano agli stati che non riconosciamo (chiave: testo normalizzato). */
  stati: Record<string, DeviceStatus | "ignora">;
  /** Categoria del gestionale per quelle scritte diversamente nel file ("" = cella vuota). */
  categorie: Record<string, string>;
  /** Unità da usare quando il file riporta solo l'importo. */
  unitaPredefinita: UnitaFile | null;
  /** Righe con uno stato diverso da "noleggiato" ma con un cliente scritto. */
  clienteSuNonNoleggiato: "errore" | "ignora";
}

export const OPZIONI_VUOTE: OpzioniImport = {
  stati: {},
  categorie: {},
  unitaPredefinita: null,
  clienteSuNonNoleggiato: "errore",
};

export interface EventoEsistente {
  data: string;
  codice: string;
  evento: string;
  cliente: string | null;
  contratto: string | null;
}

export interface EventoNoleggio {
  data: string;
  codice: string;
  cliente: string;
  telefono: string | null;
  contratto: string | null;
  categoria: string | null;
  marca: string | null;
  modello: string | null;
}

export interface ContestoImport {
  devices: Device[];
  eventi: EventoEsistente[];
  /** Categorie configurate in Impostazioni. */
  categorie: string[];
  /** Nomi già in anagrafica: "Rossi Mario" nel file diventa "Mario Rossi" se è così che è registrato. */
  clienti: string[];
  /** Prossimo numero di noleggio che il gestionale assegnerebbe da solo. */
  prossimoNumeroNoleggio: number | null;
  oggi: string;
}

export interface Modifica {
  campo: string;
  prima: string;
  dopo: string;
}

export type EsitoRiga = "nuovo" | "modificato" | "invariato" | "errore" | "ignorata";

export interface RigaPiano {
  riga: number;
  codice: string;
  /** Marca, modello, cliente: per riconoscere la riga a colpo d'occhio. */
  descrizione: string;
  esito: EsitoRiga;
  modifiche: Modifica[];
  /** Per gli errori: perché la riga non verrà scritta. Per le ignorate: perché non serve. */
  motivi: string[];
  avvisi: string[];
  /** Il gestionale sembra più aggiornato del file: la pagina la propone esclusa. */
  prudenza: boolean;
  /** Il noleggio in corso nel gestionale verrebbe chiuso. */
  rientro: boolean;
  /** Verrebbe aggiunta una riga allo storico noleggi. */
  storico: boolean;
  problema?: "doppio" | "senza-codice" | "cliente-non-noleggiato";
}

export interface Mancante {
  codice: string;
  descrizione: string;
  cliente: string;
  telefono: string;
  dal: string;
  motivo: string;
}

export interface Piano {
  righe: RigaPiano[];
  mancanti: Mancante[];
  statiSconosciuti: { chiave: string; testo: string; righe: number }[];
  categorieSconosciute: { chiave: string; testo: string; righe: number }[];
  tariffeSenzaUnita: number;
  avvisiGenerali: string[];
  categorie: string[];
}

/** Il piano più i dati che servono solo a chi scrive (mai mandati al browser). */
export interface PianoCompleto extends Piano {
  dopo: Map<number, Device>;
  eventi: Map<number, EventoNoleggio>;
}

/* ------------------------------------------------------------------ */
/* Testi                                                               */
/* ------------------------------------------------------------------ */

const pulisci = (s: string | null | undefined): string => (s ?? "").replace(/[\s\u200b\ufeff]+/g, " ").trim();

/** Minuscole, senza accenti né punteggiatura: solo per confrontare, mai da salvare. */
export function normalizzaTesto(s: string | null | undefined): string {
  return pulisci(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Come sopra, ma "Carrozzina" e "Carrozzine" diventano uguali. */
const radice = (s: string): string =>
  normalizzaTesto(s)
    .split(" ")
    .map((w) => (w.length > 3 ? w.replace(/[aeiou]$/, "") : w))
    .join(" ");

/** Le parole del nome in ordine alfabetico: "Rossi Mario" = "MARIO ROSSI". */
const chiavePersona = (nome: string | null | undefined): string => normalizzaTesto(nome).split(" ").sort().join(" ");

function stessaPersona(a: string | null, b: string | null): boolean {
  const ka = chiavePersona(a);
  return ka !== "" && ka === chiavePersona(b);
}

/** Almeno una parola "vera" in comune (di solito il cognome). */
function nomeSimile(a: string | null, b: string | null): boolean {
  if (stessaPersona(a, b)) return true;
  const parole = new Set(normalizzaTesto(a).split(" ").filter((w) => w.length >= 3));
  return normalizzaTesto(b).split(" ").some((w) => parole.has(w));
}

/** Segnaposto usati nei fogli per dire "niente": valgono come cella vuota. */
const SEGNAPOSTO = /^(?:[-–—_/\\.?]+|n\/?d|n\.d\.?|n\/?a|nessuno|nessuna|null)$/i;

function testo(c: Cella | undefined): string {
  if (!c) return "";
  const v = pulisci(c.v);
  return c.t !== "e" && SEGNAPOSTO.test(v) ? "" : v;
}

export function fmtDataIt(iso: string | null): string {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

const fmtNumero = (n: number | null): string => (n == null ? "" : String(n).replace(".", ","));

/* ------------------------------------------------------------------ */
/* Date, importi, telefoni                                             */
/* ------------------------------------------------------------------ */

const MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

function componiData(y: number, m: number, d: number): string | null {
  const data = new Date(Date.UTC(y, m - 1, d));
  if (data.getUTCFullYear() !== y || data.getUTCMonth() !== m - 1 || data.getUTCDate() !== d) return null;
  return data.toISOString().slice(0, 10);
}

/** Numero di serie di Excel (giorni dal 30/12/1899) → yyyy-mm-dd. */
export function dataDaSeriale(n: number): string {
  // Excel crede che il 29/02/1900 sia esistito: prima di lì c'è un giorno di scarto.
  const giorni = Math.floor(n) + (n < 60 ? 1 : 0);
  return new Date(Date.UTC(1899, 11, 30) + giorni * 86_400_000).toISOString().slice(0, 10);
}

/** Data italiana, ISO, con il mese in lettere o numero di serie Excel. null = non è una data. */
export function leggiData(c: Cella): string | null {
  const v = pulisci(c.v).replace(/^(?:dal|al|il)\s+/i, "");
  if (c.t === "e") return null;
  if (/^\d{5}(?:[.,]\d+)?$/.test(v)) {
    const n = Number(v.replace(",", "."));
    return n >= 36526 && n < 55153 ? dataDaSeriale(n) : null; // 2000–2050
  }
  // Un eventuale orario dopo la data non interessa.
  const orario = String.raw`(?:[T ,]+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\.\d+)?Z?)?$`;
  let m = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})` + orario).exec(v);
  if (m) return componiData(+m[1], +m[2], +m[3]);
  m = new RegExp(String.raw`^(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})` + orario).exec(v);
  if (m) return componiData(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = /^(?:[a-zàèéìòù]+\s)?(\d{1,2})[°º]?[\s\-/.]+([a-z]{3,9})\.?[\s\-/.]+(\d{4}|\d{2})$/i.exec(v);
  if (m) {
    const mese = MESI.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mese >= 0) return componiData(m[3].length === 2 ? 2000 + +m[3] : +m[3], mese + 1, +m[1]);
  }
  return null;
}

/** Le date già nel foglio possono essere state scritte a mano ("3/9/26"): per confrontarle serve la forma ISO. */
const iso = (s: string | null | undefined): string | null => (s ? leggiData({ v: s }) : null);

/** "giorno" / "settimana" / "mese" riconosciuti dentro un testo, null se non se ne parla. */
export function leggiUnita(s: string): UnitaFile | null {
  const t = ` ${normalizzaTesto(s)} `;
  if (/ (?:7 ?(?:gg|giorni)|sett|settimana|settimane|settimanal[ei]|settiman|s|week) /.test(t)) return "settimana";
  if (/ (?:30 ?(?:gg|giorni)|mese|mesi|mensil[ei]|mens|m) /.test(t)) return "mese";
  if (/ (?:giorno|giorni|giornalier[oaie]|gg|g|die|day|gior|giorn) /.test(t)) return "giorno";
  return null;
}

/** Importo in euro, con l'eventuale unità scritta nella stessa cella ("15 €/giorno"). */
export function leggiImporto(c: Cella): { importo: number; unita: UnitaFile | null } | null {
  if (c.t === "e" || c.t === "d") return null;
  const v = pulisci(c.v);
  if (c.t === "n") {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? { importo: Math.round(n * 100) / 100, unita: null } : null;
  }
  const m = /^(?:€|eur|euro)?\s*(\d{1,3}(?:[.'\s]\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:,-)?\s*(?:€|eur|euro)?\s*(.*)$/i.exec(v);
  if (!m) return null;
  const n = Number(m[1].replace(/[.'\s](?=\d{3}(?!\d))/g, "").replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const resto = m[2].replace(/^[/.\-\s]+/, "");
  const unita = resto ? leggiUnita(resto) : null;
  if (resto && !unita) return null; // c'è scritto altro: non si tira a indovinare
  return { importo: n, unita };
}

/** Cifre che contano di un telefono: senza +39 e senza lo zero iniziale che Excel mangia. */
const chiaveTelefono = (s: string | null): string => {
  let d = (s ?? "").replace(/\D/g, "").replace(/^0039/, "");
  if (d.length > 10 && d.startsWith("39")) d = d.slice(2);
  return d.replace(/^0+/, "");
};

/** "3,33E+09": Excel ha buttato via le ultime cifre, non si recuperano. */
const NOTAZIONE_SCIENTIFICA = /^\d(?:[.,]\d+)?E\+\d+$/i;

/* ------------------------------------------------------------------ */
/* Riconoscimento delle colonne                                        */
/* ------------------------------------------------------------------ */

// In ordine di preferenza: se due colonne sembrano lo stesso campo vince
// quella con il sinonimo che viene prima, l'altra resta "non usata".
const SINONIMI: Record<CampoImport, string[]> = {
  codice: ["codice ausilio", "codice", "cod ausilio", "cod", "codice carrozzina", "codice articolo", "cod articolo", "id ausilio", "numero inventario", "n inventario", "inventario", "numero ausilio", "n ausilio", "sigla", "matricola", "id"],
  categoria: ["categoria", "categoria ausilio", "cat", "tipo ausilio", "tipologia", "tipo", "reparto", "famiglia", "gruppo"],
  sottocategoria: ["sottocategoria", "sotto categoria", "sottocat", "sottotipo", "sottogruppo", "variante"],
  marca: ["marca", "marchio", "produttore", "fabbricante", "casa produttrice"],
  modello: ["modello", "modello ausilio", "mod"],
  larghezza: ["larghezza seduta", "larghezza", "largh seduta", "largh", "misura seduta", "seduta", "misura", "taglia"],
  stato: ["stato", "stato ausilio", "stato noleggio", "situazione", "disponibilita"],
  cliente: ["cliente", "nome cliente", "cognome e nome", "cognome nome", "nome e cognome", "nome cognome", "nominativo", "intestatario", "noleggiato a", "paziente", "assistito", "utente", "ragione sociale", "cognome", "nome"],
  clienteNome: ["nome del cliente"],
  telefono: ["telefono", "telefono cliente", "numero di telefono", "numero telefono", "n telefono", "tel", "cellulare", "cell", "tel cell", "recapito telefonico", "recapito", "contatto"],
  contratto: ["numero noleggio", "n noleggio", "nr noleggio", "num noleggio", "numero di noleggio", "noleggio n", "numero contratto", "n contratto", "nr contratto", "num contratto", "numero di contratto", "contratto n", "contratto"],
  dal: ["dal", "noleggiato dal", "data inizio noleggio", "inizio noleggio", "data noleggio", "data inizio", "inizio", "decorrenza", "data uscita", "uscita", "consegnato il", "data consegna", "data contratto", "data"],
  alPrevisto: ["rientro previsto", "data rientro prevista", "data rientro previsto", "al previsto", "restituzione prevista", "scadenza noleggio", "scadenza", "data scadenza", "fine noleggio", "data fine noleggio", "data fine", "fine", "fino al", "al", "rientro", "data rientro"],
  rientratoIl: ["rientrato il", "restituito il", "data restituzione", "data rientro effettivo", "rientro effettivo", "rientrato", "restituito", "restituzione", "data riconsegna", "riconsegna", "reso il"],
  tariffa: ["tariffa applicata", "tariffa", "tariffa noleggio", "canone", "canone noleggio", "prezzo noleggio", "costo noleggio", "importo noleggio", "prezzo", "importo", "costo"],
  tariffaUnita: ["tariffa unita", "unita tariffa", "unita", "giorno settimana", "periodicita", "periodo", "tipo tariffa"],
  costoConsegna: ["costo consegna", "costo di consegna", "tariffa consegna", "prezzo consegna", "spese consegna", "consegna e ritiro", "consegna", "costo trasporto", "spese trasporto", "trasporto"],
  note: ["nota noleggio", "note noleggio", "note", "nota", "annotazioni", "osservazioni", "commenti"],
  notaAusilio: ["nota ausilio", "nota magazzino", "nota interna", "nota", "note"],
  sanificazione: ["data sanificazione", "ultima sanificazione", "sanificazione", "sanificato il", "sanificata il", "sanificato", "data pulizia", "pulizia"],
};

// Contengono parole dei sinonimi ma sono tutt'altro.
const MAI = /\b(?:fiscale|cf|nascita|acquisto|vendita|email|mail|indirizzo|via|citta|localita|documento|fattura|cauzione|primo noleggio|inserimento|archiviazione|nota tariffa|foto|codice cliente|totale|giorni)\b/;

// Parole troppo generiche per valere dentro un'intestazione più lunga
// ("Nome ausilio" non è il cliente, "Tipo pagamento" non è la categoria).
const SOLO_DA_SOLE = new Set(["data", "fine", "nome", "tipo", "costo", "prezzo", "importo", "inizio", "uscita", "gruppo", "misura", "periodo"]);

/** Intestazione → forma confrontabile. "NumeroNoleggio" (com'è scritto nel foglio Google) = "numero noleggio". */
function normalizzaIntestazione(s: string): string {
  return normalizzaTesto(s.replace(/([a-zà-ù])([A-Z])/g, "$1 $2").replace(/n[°º]/gi, "n "));
}

/** Campo più probabile per un'intestazione; punteggio più basso = più sicuro. */
function campoDaIntestazione(s: string): { campo: CampoImport; punti: number }[] {
  const h = normalizzaIntestazione(s);
  if (!h || MAI.test(h)) return [];
  const out: { campo: CampoImport; punti: number }[] = [];
  for (const { key } of CAMPI) {
    SINONIMI[key].forEach((sin, i) => {
      if (h === sin) out.push({ campo: key, punti: i });
      // "Tariffa giornaliera", "Cliente attuale": vale, ma meno di un nome esatto.
      else if (sin.length >= 4 && !SOLO_DA_SOLE.has(sin) && ` ${h} `.includes(` ${sin} `)) out.push({ campo: key, punti: 100 - sin.length + i / 100 });
    });
  }
  return out.sort((a, b) => a.punti - b.punti);
}

/** Riga di intestazione: quella, fra le prime 30, dove si riconoscono più colonne diverse. -1 = nessuna. */
export function trovaIntestazione(righe: Cella[][]): number {
  let migliore = -1;
  let max = 1; // una sola parola riconosciuta può essere un titolo
  righe.slice(0, 30).forEach((riga, i) => {
    const campi = new Set<CampoImport>();
    for (const c of riga ?? []) {
      if (!c?.v || c.t || c.v.length > 60) continue;
      const trovato = campoDaIntestazione(c.v)[0];
      if (trovato) campi.add(trovato.campo);
    }
    if (campi.size > max) {
      max = campi.size;
      migliore = i;
    }
  });
  return migliore;
}

export type MappaColonne = Record<number, CampoImport>;

/** Abbina le colonne ai campi guardando l'intestazione E il contenuto. */
export function abbinaColonne(righe: Cella[][], intestazione: number): MappaColonne {
  const teste = righe[intestazione] ?? [];
  const campione = righe.slice(intestazione + 1, intestazione + 201);

  // Quota di celle piene che il campo saprebbe leggere: una colonna
  // "Consegna" piena di date non è un costo, "Misura" con S/M/L non è in cm.
  const leggibile = (col: number, campo: CampoImport): boolean => {
    const piene = campione.map((r) => r?.[col]).filter((c): c is Cella => testo(c) !== "");
    if (piene.length === 0) return true;
    const ok = (f: (c: Cella) => boolean) => piene.filter(f).length * 2 >= piene.length;
    if (campo === "dal" || campo === "alPrevisto" || campo === "sanificazione") return ok((c) => leggiData(c) != null);
    if (campo === "tariffa" || campo === "costoConsegna") return ok((c) => leggiImporto(c) != null);
    if (campo === "larghezza") return ok((c) => leggiLarghezza(c) != null);
    if (campo === "tariffaUnita") return ok((c) => leggiUnita(c.v) != null);
    if (campo === "cliente") return ok((c) => /\p{L}/u.test(c.v));
    return true;
  };

  const candidati: { col: number; campo: CampoImport; punti: number }[] = [];
  const larghezzaMax = teste.length;
  for (let col = 0; col < larghezzaMax; col++) {
    const s = teste[col]?.v ?? "";
    for (const c of campoDaIntestazione(s)) if (leggibile(col, c.campo)) candidati.push({ col, ...c });
    if (normalizzaIntestazione(s) === "consegna" && !leggibile(col, "costoConsegna") && leggibile(col, "dal")) {
      candidati.push({ col, campo: "dal", punti: 50 });
    }
  }
  candidati.sort((a, b) => a.punti - b.punti || a.col - b.col);

  const mappa: MappaColonne = {};
  const usati = new Set<CampoImport>();
  // Cognome e nome in due colonne: vanno ricomposti, non scelti l'uno o l'altro.
  const soloCognome = teste.findIndex((c) => normalizzaIntestazione(c?.v ?? "") === "cognome");
  const soloNome = teste.findIndex((c) => normalizzaIntestazione(c?.v ?? "") === "nome");
  if (soloCognome >= 0 && soloNome >= 0) {
    mappa[soloCognome] = "cliente";
    mappa[soloNome] = "clienteNome";
    usati.add("cliente").add("clienteNome");
  }
  for (const { col, campo } of candidati) {
    if (mappa[col] || usati.has(campo)) continue;
    mappa[col] = campo;
    usati.add(campo);
  }
  return mappa;
}

/** Le righe sotto l'intestazione, con le sole colonne scelte. Le righe vuote si saltano. */
export function estraiRighe(righe: Cella[][], intestazione: number, mappa: MappaColonne): RigaImport[] {
  const out: RigaImport[] = [];
  const colonne = Object.entries(mappa).map(([c, campo]) => [Number(c), campo] as const);
  for (let i = intestazione + 1; i < righe.length; i++) {
    const celle: RigaImport["celle"] = {};
    for (const [col, campo] of colonne) {
      const c = righe[i]?.[col];
      if (c && pulisci(c.v) !== "") celle[campo] = c;
    }
    if (Object.keys(celle).length > 0) out.push({ riga: i + 1, celle });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Valori                                                              */
/* ------------------------------------------------------------------ */

const STATI: Record<DeviceStatus, string[]> = {
  noleggiato: ["noleggiato", "noleggiata", "in noleggio", "a noleggio", "noleggio in corso", "nol", "occupato", "occupata", "in uso", "dal cliente", "presso cliente", "fuori"],
  disponibile: ["disponibile", "libero", "libera", "in magazzino", "magazzino", "in sede", "in negozio", "pronto", "pronta"],
  da_pulire: ["da pulire", "da sanificare", "in sanificazione", "in pulizia", "da lavare", "da igienizzare", "in attesa di sanificazione", "rientrato in attesa di sanificazione", "rientrata in attesa di sanificazione"],
  guasto: ["guasto", "guasta", "rotto", "rotta", "in riparazione", "da riparare", "in assistenza", "in manutenzione", "non funzionante"],
  da_verificare: ["da verificare", "da controllare", "verificare", "controllare"],
};
// Annotazioni finite nella colonna del cliente ("SOLO VISITA", "rientrata, da
// sanificare"): prese per un nome creerebbero un noleggio inesistente.
const NON_E_UN_NOME =
  /\b(?:visita|rientrat[oaie]|restituit[oaie]|sanifica\w*|attesa|magazzino|disponibil[ei]|guast[oa]|riparazione|verificare|controllare|pulire|vendut[oa]|rottamat[oa]|noleggiat[oa]|noleggio|esposizione|negozio|cliente|non)\b/;
const FUORI_MAGAZZINO = /^(?:vendut|rottamat|smaltit|dismess|eliminat)/;

function leggiStato(v: string): DeviceStatus | null {
  const n = normalizzaTesto(v);
  for (const s of Object.keys(STATI) as DeviceStatus[]) if (STATI[s].includes(n)) return s;
  return null;
}

function leggiLarghezza(c: Cella): number | null {
  if (c.t === "d" || c.t === "e") return null;
  const m = /^(?:cm\.?\s*)?(\d{1,3}(?:[.,]\d+)?)\s*(?:cm\.?)?$/i.exec(pulisci(c.v));
  const n = m ? Number(m[1].replace(",", ".")) : NaN;
  return n > 0 && n <= 300 ? n : null;
}

/* ------------------------------------------------------------------ */
/* Abbinamento dei codici                                              */
/* ------------------------------------------------------------------ */

const codiceSpazi = (s: string) => pulisci(s).toUpperCase().replace(/ /g, "");
const codiceSecco = (s: string) => pulisci(s).toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
const codiceSenzaZeri = (s: string) => codiceSecco(s).replace(/^0+(?=.)/, "");

function creaRicercaCodice(devices: Device[]) {
  const livelli = [pulisci, codiceSecco, codiceSenzaZeri].map((chiave) => {
    const mappa = new Map<string, number[]>();
    devices.forEach((d, i) => {
      const k = chiave(d.codice);
      if (k) mappa.set(k, [...(mappa.get(k) ?? []), i]);
    });
    return { chiave, mappa };
  });
  /** Dal confronto più stretto al più largo: ci si ferma al primo che trova qualcosa. */
  return (codice: string): { indici: number[] } => {
    for (let i = 0; i < livelli.length; i++) {
      const k = livelli[i].chiave(codice);
      const indici = k ? livelli[i].mappa.get(k) : undefined;
      if (indici) return { indici };
    }
    return { indici: [] };
  };
}

/* ------------------------------------------------------------------ */
/* Piano                                                               */
/* ------------------------------------------------------------------ */

const NUOVO: Device = {
  codice: "", categoria: "", sottocategoria: null, marca: "", modello: "", larghezza: null, stato: "da_verificare",
  cliente: null, telefono: null, contratto: null, dal: null, alPrevisto: null, tariffaApplicata: null, tariffaUnita: null,
  costoConsegna: null, notaTariffa: null, sanificazione: null, nota: null, notaNoleggio: null, foto: null,
  prezzoAcquisto: null, prezzoVendita: null, archiviato: null, dataPrimoNoleggio: null, dataInserimento: null, dataArchiviazione: null,
};

/** I campi che appartengono al singolo noleggio: gli stessi che returnDevice azzera al rientro. */
const NOLEGGIO_VUOTO = {
  cliente: null, telefono: null, contratto: null, dal: null, alPrevisto: null, tariffaApplicata: null, tariffaUnita: null,
  costoConsegna: null, notaTariffa: null, notaNoleggio: null,
} satisfies Partial<Device>;

const MOSTRATI: { key: keyof Device; label: string; fmt?: (d: Device) => string }[] = [
  { key: "stato", label: "Stato", fmt: (d) => STATUS_LABEL[d.stato] },
  { key: "cliente", label: "Cliente" },
  { key: "telefono", label: "Telefono" },
  { key: "contratto", label: "N. noleggio" },
  { key: "dal", label: "Dal", fmt: (d) => fmtDataIt(d.dal) },
  { key: "alPrevisto", label: "Rientro previsto", fmt: (d) => fmtDataIt(d.alPrevisto) },
  { key: "tariffaApplicata", label: "Tariffa", fmt: (d) => fmtNumero(d.tariffaApplicata) },
  { key: "tariffaUnita", label: "Unità tariffa" },
  { key: "costoConsegna", label: "Consegna", fmt: (d) => fmtNumero(d.costoConsegna) },
  { key: "notaTariffa", label: "Nota tariffa" },
  { key: "notaNoleggio", label: "Nota del noleggio" },
  { key: "categoria", label: "Categoria" },
  { key: "sottocategoria", label: "Sottocategoria" },
  { key: "marca", label: "Marca" },
  { key: "modello", label: "Modello" },
  { key: "larghezza", label: "Larghezza", fmt: (d) => fmtNumero(d.larghezza) },
  { key: "sanificazione", label: "Sanificazione", fmt: (d) => fmtDataIt(d.sanificazione) },
  { key: "nota", label: "Nota dell'ausilio" },
];

function differenze(prima: Device, dopo: Device, nuovo: boolean): Modifica[] {
  const out: Modifica[] = [];
  for (const { key, label, fmt } of MOSTRATI) {
    if (!nuovo && prima[key] === dopo[key]) continue;
    const leggi = (d: Device) => (fmt ? fmt(d) : String(d[key] ?? ""));
    const m = { campo: label, prima: nuovo ? "" : leggi(prima), dopo: leggi(dopo) };
    if (nuovo && m.dopo === "") continue;
    out.push(m);
  }
  return out;
}

const contiene = (tutto: string | null, parte: string) => normalizzaTesto(tutto).includes(normalizzaTesto(parte));
const giorniFa = (iso: string, oggi: string) => Math.round((Date.parse(oggi) - Date.parse(iso)) / 86_400_000);
const elenca = (n: number[]) => (n.length > 6 ? `${n.slice(0, 6).join(", ")}…` : n.join(", "));

export function calcolaPiano(righe: RigaImport[], ctx: ContestoImport, opz: OpzioniImport): PianoCompleto {
  const { devices, oggi } = ctx;
  const cerca = creaRicercaCodice(devices);
  const dopoPerRiga = new Map<number, Device>();
  const eventiPerRiga = new Map<number, EventoNoleggio>();
  const out: RigaPiano[] = [];
  const statiSconosciuti = new Map<string, { testo: string; righe: number }>();
  const categorieSconosciute = new Map<string, { testo: string; righe: number }>();
  let tariffeSenzaUnita = 0;
  const conta = (m: typeof statiSconosciuti, k: string, t: string) =>
    m.set(k, { testo: m.get(k)?.testo ?? t, righe: (m.get(k)?.righe ?? 0) + 1 });

  // Categorie note = quelle in Impostazioni più quelle già usate in magazzino.
  const categorie = [...new Set([...ctx.categorie, ...devices.map((d) => d.categoria)].map(pulisci).filter(Boolean))];
  const trovaVoce = (voci: string[], v: string): string | null => {
    const esatta = voci.find((x) => normalizzaTesto(x) === normalizzaTesto(v));
    if (esatta) return esatta;
    const simili = voci.filter((x) => radice(x) === radice(v));
    return simili.length === 1 ? simili[0] : null;
  };
  const sottocategorie = [...new Set(devices.map((d) => pulisci(d.sottocategoria)).filter(Boolean))];

  const clientiPerChiave = new Map<string, string | null>();
  for (const nome of ctx.clienti) {
    const k = chiavePersona(nome);
    // Due schede con lo stesso nome scritto diversamente: non si sceglie.
    if (k) clientiPerChiave.set(k, clientiPerChiave.has(k) ? null : pulisci(nome));
  }
  const perCodice = (tipo: string) => {
    const mappa = new Map<string, EventoEsistente[]>();
    for (const e of ctx.eventi) {
      if (e.evento !== tipo) continue;
      const k = codiceSpazi(e.codice);
      mappa.set(k, [...(mappa.get(k) ?? []), e]);
    }
    return (codice: string) => mappa.get(codiceSpazi(codice)) ?? [];
  };
  const noleggiDi = perCodice("noleggio");
  const restituzioniDi = perCodice("restituzione");

  /* --- Primo giro: di che ausilio parla ogni riga --- */
  interface Lavoro {
    r: RigaImport;
    codice: string;
    idx: number | null;
    chiave: string;
    errore: string | null;
    conclusa: string | null;
  }
  const lavori: Lavoro[] = [];
  const presenti = new Set<number>();
  const aggiungi = (riga: number, codice: string, esito: EsitoRiga, extra: Partial<RigaPiano> = {}) => {
    const p: RigaPiano = {
      riga, codice, esito, descrizione: "", modifiche: [], motivi: [], avvisi: [],
      prudenza: false, rientro: false, storico: false, ...extra,
    };
    out.push(p);
    return p;
  };
  const descriviRiga = (r: RigaImport) =>
    [r.celle.marca, r.celle.modello, r.celle.cliente, r.celle.clienteNome].map(testo).filter(Boolean).join(" ");

  for (const r of righe) {
    const c = r.celle.codice;
    const codice = testo(c);
    if (!codice) {
      if (Object.values(r.celle).every((x) => testo(x) === "")) continue;
      aggiungi(r.riga, "", "errore", {
        descrizione: descriviRiga(r) || Object.values(r.celle).map(testo).filter(Boolean).join(" ").slice(0, 80),
        motivi: ["Manca il codice dell'ausilio: non si sa a cosa si riferisce."],
        problema: "senza-codice",
      });
      continue;
    }
    if (!c?.t && SINONIMI.codice.includes(normalizzaIntestazione(codice))) {
      aggiungi(r.riga, codice, "ignorata", { motivi: ["Intestazione ripetuta."] });
      continue;
    }
    let errore: string | null = null;
    if (c?.t === "e") errore = "La cella del codice contiene un errore di Excel.";
    else if (c?.t === "d") errore = `Excel ha trasformato il codice in una data (${fmtDataIt(codice)}): riscrivilo come testo.`;
    else if (NOTAZIONE_SCIENTIFICA.test(codice)) errore = `Excel ha rovinato il codice (${codice}): riscrivilo come testo.`;
    else if (codice.length > 40) errore = "Il codice è troppo lungo per essere un codice.";

    const trovati = errore ? { indici: [] } : cerca(codice);
    if (trovati.indici.length > 1) {
      trovati.indici.forEach((i) => presenti.add(i));
      errore = `Nel gestionale ci sono ${trovati.indici.length} ausili che corrispondono a questo codice (${trovati.indici.map((i) => devices[i].codice).join(", ")}).`;
    }
    const idx = trovati.indici.length === 1 ? trovati.indici[0] : null;

    // Riga di un noleggio già finito (registro storico): non dice com'è l'ausilio oggi.
    let conclusa: string | null = null;
    const rientro = r.celle.rientratoIl;
    const rientroTesto = testo(rientro);
    if (rientro && rientroTesto) {
      const data = leggiData(rientro);
      if (data && data > oggi) errore ??= `"Rientrato il" riporta una data futura (${fmtDataIt(data)}).`;
      else if (data) conclusa = `Noleggio già concluso il ${fmtDataIt(data)}.`;
      else if (/^(?:si|x|ok|vero|true)$/.test(normalizzaTesto(rientroTesto))) conclusa = "Noleggio già concluso.";
      else if (!/^(?:no|falso|false)$/.test(normalizzaTesto(rientroTesto)))
        errore ??= `"Rientrato il": "${rientroTesto}" non è una data.`;
    }
    lavori.push({
      r, codice, idx, errore, conclusa,
      chiave: idx != null ? `#${idx}` : codiceSecco(codice) || codice,
    });
  }

  /* --- Codici doppi (le righe concluse non contano) --- */
  const perChiave = new Map<string, Lavoro[]>();
  for (const l of lavori) if (!l.conclusa) perChiave.set(l.chiave, [...(perChiave.get(l.chiave) ?? []), l]);
  const copie = new Set<Lavoro>();
  const doppi = new Map<Lavoro, string>();
  for (const gruppo of perChiave.values()) {
    if (gruppo.length < 2) continue;
    const impronta = (l: Lavoro) =>
      JSON.stringify(CAMPI.filter(({ key }) => key !== "codice").map(({ key }) => normalizzaTesto(testo(l.r.celle[key]))));
    if (gruppo.every((l) => impronta(l) === impronta(gruppo[0]))) {
      gruppo.slice(1).forEach((l) => copie.add(l));
    } else {
      const msg = `Lo stesso codice compare in più righe con dati diversi (righe ${elenca(gruppo.map((l) => l.r.riga))}): lascia solo quella giusta.`;
      gruppo.forEach((l) => doppi.set(l, msg));
    }
  }

  /* --- Secondo giro: cosa cambierebbe --- */
  const motivoMancante = new Map<number, string>();
  let rientriPassati = 0;
  let noleggiConRientro = 0;
  let senzaNumero = 0;
  let numeroMassimo = 0;

  for (const l of lavori) {
    const { r, idx } = l;
    const base = { descrizione: descriviRiga(r) };
    if (l.conclusa) {
      if (l.errore) aggiungi(r.riga, l.codice, "errore", { ...base, motivi: [l.errore] });
      else aggiungi(r.riga, l.codice, "ignorata", { ...base, motivi: [l.conclusa] });
      if (idx != null && !motivoMancante.has(idx)) motivoMancante.set(idx, `Nel file: ${l.conclusa.charAt(0).toLowerCase()}${l.conclusa.slice(1)}`);
      continue;
    }
    if (idx != null) presenti.add(idx);
    if (copie.has(l)) {
      aggiungi(r.riga, l.codice, "ignorata", { ...base, motivi: ["Riga identica a un'altra dello stesso codice."] });
      continue;
    }

    if (idx == null && !l.errore && !/\d/.test(l.codice) && CAMPI.every(({ key }) => key === "codice" || testo(r.celle[key]) === "")) {
      aggiungi(r.riga, l.codice, "ignorata", { motivi: ["C'è solo questa scritta, senza altri dati: sembra un titolo."] });
      continue;
    }
    if (idx != null && devices[idx].archiviato && FUORI_MAGAZZINO.test(normalizzaTesto(testo(r.celle.stato)))) {
      aggiungi(r.riga, devices[idx].codice, "ignorata", { ...base, motivi: ["Già archiviato anche nel gestionale."] });
      continue;
    }

    if (l.errore) {
      aggiungi(r.riga, l.codice, "errore", { ...base, motivi: [l.errore] });
      continue;
    }

    const errori: string[] = [];
    const avvisi: string[] = [];
    const primaDal = iso(devices[idx ?? -1]?.dal);
    let problema: RigaPiano["problema"];
    if (doppi.has(l)) {
      errori.push(doppi.get(l)!);
      problema = "doppio";
    }

    const prima = idx != null ? devices[idx] : NUOVO;
    const nuovo = idx == null;
    const dopo: Device = { ...prima };
    if (nuovo) {
      dopo.codice = l.codice;
      dopo.dataInserimento = oggi;
    } else {
      if (l.codice !== prima.codice) avvisi.push(`Nel file è scritto "${l.codice}": abbinato a ${prima.codice}.`);
    }

    const leggiCampoData = (campo: CampoImport, nome: string): string | null => {
      const c = r.celle[campo];
      const v = testo(c);
      if (!c || !v) return null;
      const d = leggiData(c);
      if (!d) {
        errori.push(`${nome}: "${v}" non è una data completa (serve giorno, mese e anno).`);
        return null;
      }
      if (d < "2000-01-01" || giorniFa(d, oggi) < -1100) {
        errori.push(`${nome}: ${fmtDataIt(d)} sembra un anno sbagliato.`);
        return null;
      }
      return d;
    };
    const leggiTesto = (campo: CampoImport, nome: string, max = 500): string => {
      const c = r.celle[campo];
      const v = testo(c);
      if (c?.t === "e" && v) errori.push(`${nome}: la cella contiene un errore di Excel (${v}).`);
      else if (v.length > max) errori.push(`${nome}: testo troppo lungo (${v.length} caratteri).`);
      else return v;
      return "";
    };

    /* Dati dell'ausilio: cella vuota = si lascia com'è. */
    const catFile = leggiTesto("categoria", "Categoria", 80);
    const chiaveCat = normalizzaTesto(catFile);
    const scelta = Object.hasOwn(opz.categorie, chiaveCat) ? opz.categorie[chiaveCat] : "";
    const cat = catFile ? (trovaVoce(categorie, catFile) ?? (scelta ? trovaVoce(categorie, scelta) : null)) : nuovo && scelta ? trovaVoce(categorie, scelta) : null;
    if (cat) {
      if (normalizzaTesto(cat) !== normalizzaTesto(prima.categoria)) dopo.categoria = cat;
    } else if (catFile || nuovo) {
      conta(categorieSconosciute, chiaveCat, catFile);
      if (nuovo) errori.push(catFile ? `Ausilio nuovo con una categoria che non esiste nel gestionale ("${catFile}").` : "Ausilio nuovo senza categoria.");
      else avvisi.push(`Categoria "${catFile}" sconosciuta: resta "${prima.categoria}".`);
    }
    const sub = leggiTesto("sottocategoria", "Sottocategoria", 80);
    if (sub && normalizzaTesto(sub) !== normalizzaTesto(prima.sottocategoria)) {
      const nota = trovaVoce(sottocategorie, sub) ?? sub;
      if (nota !== prima.sottocategoria) dopo.sottocategoria = nota;
    }
    const marca = leggiTesto("marca", "Marca", 120);
    if (marca && normalizzaTesto(marca) !== normalizzaTesto(prima.marca)) dopo.marca = marca;
    const modello = leggiTesto("modello", "Modello", 200);
    if (modello && normalizzaTesto(modello) !== normalizzaTesto(prima.modello)) dopo.modello = modello;
    const largTesto = testo(r.celle.larghezza);
    if (r.celle.larghezza && largTesto) {
      const n = leggiLarghezza(r.celle.larghezza);
      if (n == null) avvisi.push(`Larghezza "${largTesto}" non leggibile: lasciata com'era.`);
      else dopo.larghezza = n;
    }
    const sanificazione = leggiCampoData("sanificazione", "Sanificazione");
    if (sanificazione && sanificazione !== prima.sanificazione) {
      if (sanificazione > oggi) errori.push(`Sanificazione: ${fmtDataIt(sanificazione)} è nel futuro.`);
      else if ((iso(prima.sanificazione) ?? "") > sanificazione)
        avvisi.push(`Sanificazione: nel gestionale c'è una data più recente (${fmtDataIt(prima.sanificazione)}), resta quella.`);
      else dopo.sanificazione = sanificazione;
    }

    /* Stato */
    const statoTesto = leggiTesto("stato", "Stato", 80);
    let stato: DeviceStatus | null = null;
    if (statoTesto) {
      const chiave = normalizzaTesto(statoTesto) || statoTesto;
      const manuale = Object.hasOwn(opz.stati, chiave) ? opz.stati[chiave] : null;
      stato = leggiStato(statoTesto);
      if (stato == null && manuale) stato = manuale === "ignora" ? null : manuale;
      else if (stato == null && FUORI_MAGAZZINO.test(chiave)) {
        errori.push(`Nel file è "${statoTesto}": la vendita o la rottamazione si registra dal Magazzino, non da qui.`);
      } else if (stato == null) {
        conta(statiSconosciuti, chiave, statoTesto);
        errori.push(`Stato "${statoTesto}" non riconosciuto.`);
      }
    }

    /* Dati del noleggio */
    const cognome = leggiTesto("cliente", "Cliente", 120);
    const nomeProprio = leggiTesto("clienteNome", "Nome del cliente", 120);
    let cliente = pulisci(`${cognome} ${nomeProprio}`) || null;
    if (cliente && (!/\p{L}{2}/u.test(cliente) || r.celle.cliente?.t === "d")) {
      errori.push(`Cliente: "${cliente}" non sembra un nome.`);
      cliente = null;
    } else if (cliente && NON_E_UN_NOME.test(normalizzaTesto(cliente))) {
      errori.push(`Al posto del cliente c'è scritto "${cliente}", che sembra un'annotazione e non un nome.`);
      cliente = null;
    }
    const dal = leggiCampoData("dal", "Noleggiato dal");
    const alPrevisto = leggiCampoData("alPrevisto", "Rientro previsto");
    const contratto = leggiTesto("contratto", "Numero noleggio", 60);
    if (contratto && (r.celle.contratto?.t === "d" || NOTAZIONE_SCIENTIFICA.test(contratto)))
      errori.push(`Numero noleggio: Excel lo ha rovinato (${contratto}), riscrivilo come testo.`);
    else if (contratto && !/\d/.test(contratto)) errori.push(`Numero noleggio: "${contratto}" non contiene un numero.`);
    let telefono = leggiTesto("telefono", "Telefono", 120);
    if (telefono && (r.celle.telefono?.t === "d" || NOTAZIONE_SCIENTIFICA.test(telefono)))
      errori.push(`Telefono: Excel lo ha rovinato (${telefono}), riscrivilo come testo.`);
    else if (telefono && telefono.replace(/\D/g, "").length < 5) errori.push(`Telefono: "${telefono}" non sembra un numero.`);
    else if (/^[124-79]\d{7,9}$/.test(telefono)) {
      // I fissi italiani iniziano per 0: se manca, l'ha tolto Excel.
      telefono = `0${telefono}`;
      if (chiaveTelefono(telefono) !== chiaveTelefono(prima.telefono)) avvisi.push(`Telefono: aggiunto lo zero iniziale (${telefono}).`);
    }

    const eraNoleggiato = prima.stato === "noleggiato";
    const datiNoleggio = Boolean(dal || alPrevisto || contratto);
    let rientro = false;
    let prudenza = false;
    let noleggio = false;

    if (stato && stato !== "noleggiato") {
      if (cliente && opz.clienteSuNonNoleggiato === "errore") {
        errori.push(`Risulta "${STATUS_LABEL[stato]}" ma c'è scritto un cliente (${cliente}): non si capisce se è fuori o no.`);
        problema ??= "cliente-non-noleggiato";
      } else if (cliente || datiNoleggio) {
        avvisi.push("Non è noleggiato: cliente e date del noleggio nel file non vengono usati.");
      }
      dopo.stato = stato;
      if (eraNoleggiato) {
        rientro = true;
        // "Da verificare" tiene i dati del noleggio, per sapere chi chiamare.
        if (stato !== "da_verificare") Object.assign(dopo, NOLEGGIO_VUOTO);
        if (primaDal && giorniFa(primaDal, oggi) <= 14) {
          prudenza = true;
          avvisi.push(`Nel gestionale il noleggio a ${prima.cliente ?? "un cliente"} è iniziato da poco (${fmtDataIt(primaDal)}): potrebbe essere più recente del file.`);
        }
      } else if (prima.stato === "da_pulire" && stato === "disponibile" && dopo.sanificazione === prima.sanificazione) {
        prudenza = true;
        avvisi.push("Nel gestionale è ancora da sanificare e il file non riporta una sanificazione nuova.");
      }
    } else if (cliente || stato === "noleggiato" || datiNoleggio) {
      noleggio = true;
      const stesso = eraNoleggiato || prima.cliente != null;
      if (!cliente) {
        // Senza nome si aggiorna solo se è evidente che è lo stesso noleggio.
        if (!stesso || !prima.cliente) errori.push(stato ? "Risulta noleggiato ma manca il nome del cliente." : "Ci sono date o numero di noleggio ma manca il nome del cliente.");
        else if ((dal && dal !== primaDal) || (contratto && prima.contratto && contratto !== prima.contratto))
          errori.push(`Manca il nome del cliente e i dati sono diversi da quelli del noleggio a ${prima.cliente}: potrebbe essere un'altra persona.`);
      }
      const stessoNoleggio =
        prima.cliente != null &&
        (!cliente ||
          stessaPersona(cliente, prima.cliente) ||
          (nomeSimile(cliente, prima.cliente) &&
            ((dal != null && dal === primaDal) || (contratto !== "" && contratto === prima.contratto))));
      if (!stessoNoleggio) {
        // Un altro cliente è un altro noleggio: telefono, numero, tariffa e
        // date del precedente non vanno attaccati al nome nuovo.
        Object.assign(dopo, NOLEGGIO_VUOTO);
        if (eraNoleggiato && primaDal && (dal == null || primaDal > dal)) {
          prudenza = true;
          avvisi.push(
            dal
              ? `Nel gestionale il noleggio a ${prima.cliente} è più recente (dal ${fmtDataIt(primaDal)}) di quello nel file.`
              : `Cambia il cliente ma nel file non c'è la data di inizio: controlla che non sia un dato vecchio.`
          );
        }
      }
      if (!eraNoleggiato && !nuovo) {
        const reso = restituzioniDi(prima.codice).find(
          (e) => stessaPersona(e.cliente, cliente ?? prima.cliente) && (iso(e.data) ?? "") >= (dal ?? "0")
        );
        if (reso) {
          prudenza = true;
          avvisi.push(`Nel gestionale ${reso.cliente} lo ha già restituito il ${fmtDataIt(reso.data)}: il file potrebbe essere più vecchio.`);
        }
      }
      dopo.stato = "noleggiato";
      if (cliente && !stessaPersona(cliente, prima.cliente)) dopo.cliente = clientiPerChiave.get(chiavePersona(cliente)) || cliente;
      if (telefono && chiaveTelefono(telefono) !== chiaveTelefono(dopo.telefono)) dopo.telefono = telefono;
      if (contratto && contratto !== dopo.contratto) dopo.contratto = contratto;
      if (dal) dopo.dal = dal;
      if (alPrevisto) dopo.alPrevisto = alPrevisto;
      const [inizio, fine] = [iso(dopo.dal), iso(dopo.alPrevisto)];
      if (inizio && fine && fine < inizio) {
        // Una vecchia scadenza rimasta indietro rispetto alla nuova data di inizio non ha più senso.
        if (alPrevisto) errori.push(`Il rientro previsto (${fmtDataIt(fine)}) viene prima dell'inizio (${fmtDataIt(inizio)}).`);
        else dopo.alPrevisto = null;
      }
      if (dal && dal > oggi) avvisi.push(`Il noleggio inizia nel futuro (${fmtDataIt(dal)}).`);
      if (!dopo.dal) avvisi.push("Manca la data di inizio: il noleggio non comparirà nel Registro.");

      const tariffa = r.celle.tariffa;
      const tariffaTesto = testo(tariffa);
      const unitaTesto = testo(r.celle.tariffaUnita);
      const unitaCella = unitaTesto ? leggiUnita(unitaTesto) : null;
      if (unitaTesto && !unitaCella) errori.push(`Unità della tariffa: "${unitaTesto}" non riconosciuta (giorno o settimana).`);
      if (tariffa && tariffaTesto) {
        const letto = leggiImporto(tariffa);
        if (!letto) errori.push(`Tariffa: "${tariffaTesto}" non è un importo.`);
        else {
          const unita = letto.unita ?? unitaCella ?? opz.unitaPredefinita ?? dopo.tariffaUnita;
          if (unita === "mese") avvisi.push(`Tariffa mensile (${fmtNumero(letto.importo)} €) non importata: il gestionale conosce solo giorno e settimana.`);
          else if (unita) {
            dopo.tariffaApplicata = letto.importo;
            dopo.tariffaUnita = unita;
          } else if (!unitaTesto) {
            tariffeSenzaUnita++;
            avvisi.push(`Tariffa ${fmtNumero(letto.importo)} € non importata: non si sa se è al giorno o a settimana.`);
          }
        }
      }
      const consegna = r.celle.costoConsegna;
      const consegnaTesto = testo(consegna);
      if (consegna && consegnaTesto) {
        const letto = leggiImporto(consegna);
        if (!letto || letto.unita) errori.push(`Costo di consegna: "${consegnaTesto}" non è un importo.`);
        else dopo.costoConsegna = letto.importo;
      }
    } else if (eraNoleggiato && idx != null) {
      // C'è l'ausilio ma nessuna traccia del noleggio: decide chi importa, come per gli assenti.
      presenti.delete(idx);
      motivoMancante.set(idx, "Nel file c'è, ma senza stato né cliente.");
    } else if (nuovo && !stato) {
      avvisi.push("Il file non dice in che stato è: verrà messo \"Da verificare\".");
    }

    const note = leggiTesto("note", "Note", 2000);
    const notaAusilio = leggiTesto("notaAusilio", "Nota dell'ausilio", 5000);
    if (note && noleggio && !contiene(prima.nota, note) && normalizzaTesto(note) !== normalizzaTesto(dopo.notaNoleggio)) dopo.notaNoleggio = note;
    for (const n of [notaAusilio, noleggio ? "" : note]) {
      if (!n || contiene(dopo.nota, n)) continue;
      // La nota dell'ausilio è scritta a mano nel tempo: si allunga, non si
      // sostituisce — tranne quando il file contiene già tutta quella di prima.
      dopo.nota = !dopo.nota || contiene(n, dopo.nota) ? n : `${dopo.nota}\n${n}`;
      if (dopo.nota.length > 20000) errori.push("La nota dell'ausilio diventerebbe troppo lunga.");
    }
    if (nuovo && !marca && !modello && !cliente && !stato)
      errori.push("C'è solo il codice, senza altri dati: potrebbe essere un titolo o un totale.");

    if (prima.archiviato && errori.length === 0) {
      if (!noleggio && differenze(prima, dopo, false).length === 0) {
        aggiungi(r.riga, prima.codice, "ignorata", { ...base, motivi: [`Nel gestionale è archiviato (${prima.archiviato}) e i dati coincidono.`] });
        continue;
      }
      errori.push(`Nel gestionale questo ausilio è archiviato (${prima.archiviato}): ripristinalo dal Magazzino prima di aggiornarlo.`);
    }

    if (!base.descrizione) base.descrizione = [prima.marca, prima.modello, prima.cliente].filter(Boolean).join(" ");
    if (errori.length > 0) {
      aggiungi(r.riga, nuovo ? l.codice : prima.codice, "errore", { ...base, motivi: [...new Set(errori)], avvisi, problema });
      continue;
    }

    /* Storico: solo se questo noleggio non c'è già. */
    let evento: EventoNoleggio | null = null;
    if (noleggio && cliente && dopo.cliente && dopo.dal) {
      const gia = noleggiDi(dopo.codice).some(
        (e) =>
          (iso(e.data) === iso(dopo.dal) && nomeSimile(e.cliente, dopo.cliente)) ||
          (e.contratto != null && e.contratto === dopo.contratto && stessaPersona(e.cliente, dopo.cliente))
      );
      if (!gia) {
        evento = {
          data: dopo.dal, codice: dopo.codice, cliente: dopo.cliente, telefono: dopo.telefono, contratto: dopo.contratto,
          categoria: dopo.categoria || null, marca: dopo.marca || null, modello: dopo.modello || null,
        };
      }
    }
    if (noleggio) {
      if (alPrevisto) noleggiConRientro++;
      if (alPrevisto && alPrevisto < oggi) rientriPassati++;
      if (!dopo.contratto) senzaNumero++;
      if (/^\d{1,9}$/.test(contratto)) numeroMassimo = Math.max(numeroMassimo, Number(contratto));
    }

    const modifiche = differenze(prima, dopo, nuovo);
    const scrive = nuovo || modifiche.length > 0;
    if (scrive) dopoPerRiga.set(r.riga, dopo);
    if (evento) eventiPerRiga.set(r.riga, evento);
    aggiungi(r.riga, dopo.codice, nuovo ? "nuovo" : scrive ? "modificato" : "invariato", {
      ...base, modifiche, avvisi, prudenza, rientro, storico: evento != null,
    });
  }

  /* --- Noleggiati nel gestionale, assenti nel file --- */
  const mancanti: Mancante[] = [];
  devices.forEach((d, i) => {
    if (d.stato !== "noleggiato" || d.archiviato || presenti.has(i)) return;
    mancanti.push({
      codice: d.codice,
      descrizione: [d.categoria, d.marca, d.modello].filter(Boolean).join(" "),
      cliente: d.cliente ?? "", telefono: d.telefono ?? "", dal: fmtDataIt(d.dal),
      motivo: motivoMancante.get(i) ?? "Nel file non c'è.",
    });
  });

  const avvisiGenerali: string[] = [];
  if (rientriPassati >= 5 && rientriPassati * 2 > noleggiConRientro) {
    avvisiGenerali.push(
      `${rientriPassati} noleggi su ${noleggiConRientro} hanno il "Rientro previsto" già passato. Se quella colonna indica quando l'ausilio è tornato davvero, torna alle colonne e scegli "Rientrato il".`
    );
  }
  if (senzaNumero > 0) avvisiGenerali.push(`${senzaNumero} noleggi non hanno un numero di noleggio: verranno importati senza, il gestionale non ne inventa uno.`);
  if (ctx.prossimoNumeroNoleggio != null && numeroMassimo >= ctx.prossimoNumeroNoleggio) {
    avvisiGenerali.push(
      `Nel file c'è il numero di noleggio ${numeroMassimo}, ma il gestionale ne assegnerà da solo a partire da ${ctx.prossimoNumeroNoleggio}: quelli già usati verranno saltati, controlla però che i numeri nel file siano giusti.`
    );
  }

  const elenco = (m: typeof statiSconosciuti) => [...m].map(([chiave, x]) => ({ chiave, ...x }));
  return {
    righe: out.sort((a, b) => a.riga - b.riga), mancanti, tariffeSenzaUnita, avvisiGenerali, categorie,
    statiSconosciuti: elenco(statiSconosciuti), categorieSconosciute: elenco(categorieSconosciute),
    dopo: dopoPerRiga, eventi: eventiPerRiga,
  };
}

/** Il nuovo magazzino completo e gli eventi da accodare, tolte le righe escluse a mano. Non modifica `devices`. */
export function applicaPiano(
  devices: Device[],
  piano: PianoCompleto,
  escluse: ReadonlySet<number>,
  daVerificare: ReadonlySet<string>
): { devices: Device[]; eventi: EventoNoleggio[]; cambiati: number } {
  const indice = new Map(devices.map((d, i) => [d.codice, i]));
  const risultato = [...devices];
  const eventi: EventoNoleggio[] = [];
  let cambiati = 0;
  for (const r of piano.righe) {
    if (escluse.has(r.riga)) continue;
    const dopo = piano.dopo.get(r.riga);
    if (dopo) {
      const i = indice.get(dopo.codice);
      if (i != null) risultato[i] = dopo;
      else risultato.push(dopo);
      cambiati++;
    }
    const evento = piano.eventi.get(r.riga);
    if (evento) eventi.push(evento);
  }
  const mancanti = new Set(piano.mancanti.map((m) => m.codice));
  devices.forEach((d, i) => {
    if (d.stato !== "noleggiato" || !daVerificare.has(d.codice) || !mancanti.has(d.codice)) return;
    // Solo lo stato: cliente, telefono e date restano, servono per la telefonata.
    risultato[i] = { ...risultato[i], stato: "da_verificare" };
    cambiati++;
  });
  // Dal più vecchio al più recente, come se fossero stati registrati man mano.
  eventi.sort((a, b) => a.data.localeCompare(b.data));
  return { devices: risultato, eventi, cambiati };
}

/* ------------------------------------------------------------------ */
/* Controllo della richiesta (lato server)                             */
/* ------------------------------------------------------------------ */

export const MAX_RIGHE = 3000;
export const MAX_CARATTERI_CELLA = 5000;
/** Sotto i 4,5 MB che Vercel accetta per una richiesta. */
export const MAX_BYTE_RICHIESTA = 4_000_000;

const oggetto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Valida ciò che arriva dal browser; lancia un messaggio leggibile se non torna. */
export function validaRichiesta(body: unknown): { righe: RigaImport[]; opzioni: OpzioniImport } {
  if (!oggetto(body) || !Array.isArray(body.righe)) throw new Error("Richiesta non valida.");
  if (body.righe.length === 0) throw new Error("Il file non contiene righe da importare.");
  if (body.righe.length > MAX_RIGHE) throw new Error(`Il file ha troppe righe: al massimo ${MAX_RIGHE}.`);
  const campi = new Set<string>(CAMPI.map((c) => c.key));
  const viste = new Set<number>();
  const righe = body.righe.map((r: unknown): RigaImport => {
    if (!oggetto(r) || !Number.isInteger(r.riga) || (r.riga as number) < 1 || viste.has(r.riga as number) || !oggetto(r.celle))
      throw new Error("Richiesta non valida.");
    viste.add(r.riga as number);
    const celle: RigaImport["celle"] = {};
    for (const [k, c] of Object.entries(r.celle)) {
      if (!campi.has(k) || !oggetto(c) || typeof c.v !== "string" || (c.t !== undefined && c.t !== "n" && c.t !== "d" && c.t !== "e"))
        throw new Error("Richiesta non valida.");
      if (c.v.length > MAX_CARATTERI_CELLA) throw new Error(`Riga ${r.riga}: una cella contiene troppo testo.`);
      celle[k as CampoImport] = c.t ? { v: c.v, t: c.t } : { v: c.v };
    }
    return { riga: r.riga as number, celle };
  });

  const o = oggetto(body.opzioni) ? body.opzioni : {};
  const opzioni: OpzioniImport = { stati: {}, categorie: {}, unitaPredefinita: null, clienteSuNonNoleggiato: "errore" };
  if (oggetto(o.stati))
    for (const [k, v] of Object.entries(o.stati))
      if (v === "ignora" || (typeof v === "string" && Object.hasOwn(STATUS_LABEL, v))) opzioni.stati[k] = v as DeviceStatus | "ignora";
  if (oggetto(o.categorie)) for (const [k, v] of Object.entries(o.categorie)) if (typeof v === "string") opzioni.categorie[k] = v;
  if (o.unitaPredefinita === "giorno" || o.unitaPredefinita === "settimana" || o.unitaPredefinita === "mese")
    opzioni.unitaPredefinita = o.unitaPredefinita;
  if (o.clienteSuNonNoleggiato === "ignora") opzioni.clienteSuNonNoleggiato = "ignora";
  return { righe, opzioni };
}

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

const ESITO_FATTO: Record<EsitoRiga, string> = {
  nuovo: "Aggiunto", modificato: "Aggiornato", invariato: "Già a posto", errore: "NON scritto (errore)", ignorata: "Non usata",
};
const ESITO_DA_FARE: Record<EsitoRiga, string> = {
  nuovo: "Da aggiungere", modificato: "Da aggiornare", invariato: "Già a posto", errore: "Errore: non verrà scritta", ignorata: "Non usata",
};

/** Una cella che inizia con = + - @ verrebbe eseguita da Excel come formula: l'apostrofo la rende testo. */
function cellaCsv(v: string): string {
  const sicura = /^[=@\t\r]/.test(v) || (/^[+-]/.test(v) && !/^[+-][\d\s./]*$/.test(v)) ? `'${v}` : v;
  return /[";\n\r]/.test(sicura) ? `"${sicura.replace(/"/g, '""')}"` : sicura;
}

/** Report per Excel italiano (punto e virgola, UTF-8 con BOM): una riga per ogni dato cambiato, con il valore di prima. */
export function reportCsv(
  piano: Piano,
  scelte: { escluse: ReadonlySet<number>; daVerificare: ReadonlySet<string> },
  info: { file: string; quando: string; fatto: boolean; storicoFallito?: boolean }
): string {
  const etichette = info.fatto ? ESITO_FATTO : ESITO_DA_FARE;
  const righe: string[][] = [
    [info.fatto ? "Importazione noleggi eseguita" : "Anteprima importazione noleggi (non ancora eseguita)", info.quando, info.file],
    [],
    ["Riga del file", "Codice", "Ausilio / cliente", "Esito", "Dato", "Prima", "Dopo", "Messaggi"],
  ];
  for (const r of piano.righe) {
    const esclusa = scelte.escluse.has(r.riga) && (r.esito === "nuovo" || r.esito === "modificato" || r.storico);
    const messaggi = [...r.motivi, ...r.avvisi];
    if (r.storico && !esclusa) messaggi.push(info.storicoFallito ? "Storico NON aggiornato" : info.fatto ? "Aggiunto allo storico" : "Verrà aggiunto allo storico");
    const inizio = [String(r.riga), r.codice, r.descrizione, esclusa ? "Esclusa a mano: non scritta" : etichette[r.esito]];
    if (r.modifiche.length === 0) righe.push([...inizio, "", "", "", messaggi.join(" ")]);
    r.modifiche.forEach((m, i) => righe.push([...inizio, m.campo, m.prima, m.dopo, i === 0 ? messaggi.join(" ") : ""]));
  }
  for (const m of piano.mancanti) {
    const segna = scelte.daVerificare.has(m.codice);
    righe.push([
      "—", m.codice, `${m.descrizione} ${m.cliente}`.trim(), segna ? (info.fatto ? "Segnato da verificare" : "Da segnare da verificare") : "Lasciato com'era",
      segna ? "Stato" : "", segna ? "Noleggiato" : "", segna ? "Da verificare" : "", `Noleggiato nel gestionale. ${m.motivo}`,
    ]);
  }
  return "\ufeff" + righe.map((r) => r.map(cellaCsv).join(";")).join("\r\n") + "\r\n";
}
