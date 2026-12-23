import "server-only";
import { allineaColonne } from "./colonne";
import { DatiNonValidi, rigaDiTesto } from "./impostazioni-validazione";
import { parseNumero } from "./importo";
import { readSheet, writeSheet } from "./sheets";

export interface CompanySettings {
  ragioneSociale: string;
  indirizzo: string;
  partitaIva: string;
  telefono: string;
  /** Non più usato: i documenti hanno sempre il marchio Medical Center (vedi
   * pdf/logo.tsx). Resta perché la colonna esiste nel foglio. */
  logoUrl: string;
  /** Firma caricata una volta sola da Impostazioni, inserita automaticamente
   * al posto della riga vuota "Firma della direzione" nella stampa di
   * consegna dei fascicoli plantari (dichiarazione di conformità). */
  firmaDirezioneUrl: string;
  /** Testo segnaposto delle condizioni generali, mostrato in corpo piccolo sui documenti. */
  condizioniGenerali: string;
  /** Testo segnaposto dell'informativa privacy, mostrato in corpo piccolo sui documenti. */
  informativaPrivacy: string;
  /** Punti fedeltà accreditati per ogni euro di saldo su una commessa
   * ritirata (vedi commesse.ts). */
  puntiPerEuro: number;
  /** Soglia punti/euro del premio fedeltà mostrata come riferimento in
   * Clienti (es. 500 punti -> 25€): non applica automaticamente lo sconto,
   * solo un promemoria per l'operatore. */
  sogliaPremioPunti: number;
  sogliaPremioEuro: number;
  /** Regolamento del programma fedeltà, stampato sul modulo di adesione da
   * far firmare a un nuovo iscritto (vedi FidelityModule.tsx). */
  regolamentoFedelta: string;
  /** Informativa privacy specifica per l'adesione alla carta fedeltà (art.
   * 13 GDPR): distinta da informativaPrivacy perché parla di dati raccolti
   * e finalità della tessera fedeltà, non del noleggio di un ausilio. */
  informativaPrivacyFedelta: string;
}

const TAB = "Impostazioni";
const HEADER = [
  "RagioneSociale",
  "Indirizzo",
  "PartitaIVA",
  "Telefono",
  "LogoURL",
  "FirmaDirezioneURL",
  "CondizioniGenerali",
  "InformativaPrivacy",
  "PuntiPerEuro",
  "SogliaPremioPunti",
  "SogliaPremioEuro",
  "RegolamentoFedelta",
  "InformativaPrivacyFedelta",
];

// Segnaposto: NON è una clausola legale valida, va rivista da un
// commercialista o consulente prima di un uso reale con i clienti.
export const DEFAULT_CONDIZIONI_GENERALI =
  "Il sottoscritto dichiara di aver ricevuto in noleggio l'ausilio sopra descritto e di averlo verificato funzionante e in buono stato. Si impegna a restituirlo nelle medesime condizioni, salvo la normale usura d'uso. [Testo segnaposto: da far verificare e integrare da un commercialista o consulente prima dell'uso reale con i clienti.]";

// Segnaposto onesto, NON un'informativa legalmente valida: manca almeno la
// conferma di un legale sui tempi di conservazione (variano per obblighi
// fiscali/civilistici) e sull'eventuale trattamento di categorie particolari
// di dati (l'ausilio noleggiato può indirettamente far emergere informazioni
// sulla salute del cliente, categoria che il GDPR tutela in modo rafforzato).
export const DEFAULT_INFORMATIVA_PRIVACY =
  "Informativa privacy (art. 13 Regolamento UE 2016/679). Titolare del trattamento: la ragione sociale indicata in testa a questo documento. Dati raccolti: nome e cognome, telefono, ausilio noleggiato ed eventuale firma. Finalità: gestione del noleggio e adempimenti contrattuali, fiscali e amministrativi conseguenti. Base giuridica: esecuzione del contratto di noleggio e obblighi di legge. I dati non vengono ceduti a terzi, salvo obblighi di legge. Conservazione: per la durata del rapporto e per il periodo successivo richiesto dagli obblighi fiscali e civilistici. L'interessato può in ogni momento richiedere accesso, rettifica, cancellazione o opposizione al trattamento dei propri dati contattando il titolare ai recapiti indicati su questo documento. [Testo segnaposto: da far verificare e integrare da un legale o consulente privacy prima dell'uso reale con i clienti — in particolare i tempi di conservazione e l'eventuale trattamento di categorie particolari di dati.]";

const DEFAULT_PUNTI_PER_EURO = 1;
const DEFAULT_SOGLIA_PREMIO_PUNTI = 500;
const DEFAULT_SOGLIA_PREMIO_EURO = 25;

// Segnaposto ispirato al modulo di adesione già in uso (fedelta.store): da
// far rivedere prima dell'uso reale, in particolare durata della tessera e
// condizioni di scadenza dei punti.
export const DEFAULT_REGOLAMENTO_FEDELTA =
  "Regolamento Carta Fedeltà. L'adesione al programma fedeltà è gratuita e riservata ai clienti maggiorenni. Per ogni euro speso in negozio (vendite e riparazioni) viene accreditato 1 punto sulla tessera del cliente. I punti sono personali, non cedibili e non convertibili in denaro. Raggiunta la soglia indicata sul retro/in negozio, i punti possono essere utilizzati come sconto sui prodotti o servizi disponibili, a discrezione del negozio. La tessera e i punti non hanno scadenza salvo comunicazione contraria esposta in negozio. Il negozio si riserva il diritto di modificare il regolamento dandone comunicazione ai clienti iscritti. [Testo segnaposto: da far verificare da un consulente prima dell'uso reale con i clienti.]";

// Segnaposto ispirato al modulo di adesione fedeltà realmente già in uso
// (stessa struttura art. 13 GDPR, incluso il periodo di conservazione di 24
// mesi): da far verificare da un legale prima dell'uso reale, in
// particolare l'eventuale trattamento di categorie particolari di dati.
export const DEFAULT_INFORMATIVA_PRIVACY_FEDELTA =
  "Informativa privacy (art. 13 Regolamento UE 2016/679) — Adesione alla Carta Fedeltà. Titolare del trattamento: la ragione sociale indicata in testa a questo documento, contattabile ai recapiti indicati. 1) Dati raccolti: nome, cognome, sesso, data e luogo di nascita, indirizzo, telefono, email, acquisti effettuati. 2) Modalità: il trattamento avviene con strumenti informatici e/o cartacei, con misure adeguate a tutelarne sicurezza e riservatezza. 3) Finalità: a) rilascio della Carta Fedeltà e gestione delle attività necessarie a consentire la fruizione di sconti, promozioni, premi e la partecipazione alla raccolta punti; b) solo previo consenso specifico, attività di marketing diretto (es. invio di comunicazioni promozionali via email, SMS); c) solo previo consenso specifico, attività di profilazione (es. analisi delle abitudini d'acquisto). 4) Natura del conferimento: per la finalità a) il conferimento è necessario al rilascio della tessera; per le finalità b) e c) è facoltativo e il rifiuto non pregiudica il rilascio della tessera né l'accesso ai suoi benefici. 5) Ambito di diffusione: i dati sono trattati da personale autorizzato e da eventuali fornitori di servizi informatici di cui il titolare si avvale, e non sono diffusi a terzi salvo obblighi di legge. 6) Periodo di conservazione: per la durata del programma fedeltà e comunque non oltre 24 mesi dall'ultimo movimento, salvo termini più lunghi imposti da obblighi di legge. 7) Diritti dell'interessato: accesso, rettifica, cancellazione, limitazione, portabilità e opposizione al trattamento, esercitabili in ogni momento contattando il titolare. [Testo segnaposto: da far verificare e integrare da un legale o consulente privacy prima dell'uso reale con i clienti.]";

export const EMPTY_SETTINGS: CompanySettings = {
  ragioneSociale: "",
  indirizzo: "",
  partitaIva: "",
  telefono: "",
  logoUrl: "",
  firmaDirezioneUrl: "",
  condizioniGenerali: DEFAULT_CONDIZIONI_GENERALI,
  informativaPrivacy: DEFAULT_INFORMATIVA_PRIVACY,
  puntiPerEuro: DEFAULT_PUNTI_PER_EURO,
  sogliaPremioPunti: DEFAULT_SOGLIA_PREMIO_PUNTI,
  sogliaPremioEuro: DEFAULT_SOGLIA_PREMIO_EURO,
  regolamentoFedelta: DEFAULT_REGOLAMENTO_FEDELTA,
  informativaPrivacyFedelta: DEFAULT_INFORMATIVA_PRIVACY_FEDELTA,
};

// `Number(v) || fallback` tratterebbe un valore salvato apposta come 0 (es.
// programma fedeltà messo in pausa con "punti per euro" a zero) come cella
// vuota, ripristinando il default a ogni lettura — qui invece 0 resta 0.
// Il gestionale scrive "0.5", chi corregge il foglio a mano "0,5": Number
// capisce solo il primo, parseNumero copre il secondo.
function numOrDefault(v: string | undefined, fallback: number): number {
  if (v == null || v.trim() === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : (parseNumero(v) ?? fallback);
}

/**
 * Come getSettings, ma non solleva mai: se il foglio non risponde (quota
 * Google esaurita, rete assente) restituisce i valori predefiniti.
 *
 * Da usare nelle pagine dove le impostazioni servono solo per contorno —
 * logo e regole fedeltà — e non vale la pena mostrare all'operatore la
 * pagina di errore del framework, in inglese, al posto del suo lavoro.
 */
export async function getSettingsSafe(): Promise<CompanySettings> {
  return getSettings().catch(() => EMPTY_SETTINGS);
}

export async function getSettings(): Promise<CompanySettings> {
  const rows = await readSheet(TAB);
  return rows[1] ? daRiga(allineaColonne(rows[0], HEADER, rows[1])) : EMPTY_SETTINGS;
}

function daRiga(row: string[]): CompanySettings {
  const [
    ragioneSociale,
    indirizzo,
    partitaIva,
    telefono,
    logoUrl,
    firmaDirezioneUrl,
    condizioniGenerali,
    informativaPrivacy,
    puntiPerEuro,
    sogliaPremioPunti,
    sogliaPremioEuro,
    regolamentoFedelta,
    informativaPrivacyFedelta,
  ] = row;

  return {
    ragioneSociale: ragioneSociale || "",
    indirizzo: indirizzo || "",
    partitaIva: partitaIva || "",
    telefono: telefono || "",
    logoUrl: logoUrl || "",
    firmaDirezioneUrl: firmaDirezioneUrl || "",
    condizioniGenerali: condizioniGenerali || DEFAULT_CONDIZIONI_GENERALI,
    informativaPrivacy: informativaPrivacy || DEFAULT_INFORMATIVA_PRIVACY,
    puntiPerEuro: numOrDefault(puntiPerEuro, DEFAULT_PUNTI_PER_EURO),
    sogliaPremioPunti: numOrDefault(sogliaPremioPunti, DEFAULT_SOGLIA_PREMIO_PUNTI),
    sogliaPremioEuro: numOrDefault(sogliaPremioEuro, DEFAULT_SOGLIA_PREMIO_EURO),
    regolamentoFedelta: regolamentoFedelta || DEFAULT_REGOLAMENTO_FEDELTA,
    informativaPrivacyFedelta: informativaPrivacyFedelta || DEFAULT_INFORMATIVA_PRIVACY_FEDELTA,
  };
}

// Ben sotto il limite di 50.000 caratteri per cella di Google Sheets: un
// testo più lungo farebbe fallire l'intero salvataggio delle impostazioni
// (compreso il logo, che vive in un'altra cella della stessa riga).
const MAX_TESTO_LEGALE = 20000;
const MAX_IMMAGINE = 49_000;

// Il generatore PDF (@react-pdf/renderer) carica logo e firma come farebbe
// un browser: un URL http(s) o un percorso locale verrebbero risolti e
// richiesti dal server. Si ammettono solo PNG e JPEG incorporati, i due
// formati che /api/upload-logo produce e che i PDF sanno stampare: un
// generico "data:image/" lasciava passare anche gli SVG.
const IMMAGINE_RE = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

function testoLegale(valore: unknown, etichetta: string): string {
  if (typeof valore !== "string") throw new DatiNonValidi(`${etichetta}: valore non valido.`);
  const pulito = valore.replace(/\r\n?/g, "\n").trim();
  if (pulito.length > MAX_TESTO_LEGALE) {
    throw new DatiNonValidi(
      `${etichetta}: ${pulito.length.toLocaleString("it-IT")} caratteri, il massimo è ${MAX_TESTO_LEGALE.toLocaleString("it-IT")}. Abbrevia il testo prima di salvare.`
    );
  }
  return pulito;
}

function immagine(valore: unknown, etichetta: string): string {
  if (valore === "") return "";
  if (typeof valore !== "string" || valore.length > MAX_IMMAGINE || !IMMAGINE_RE.test(valore)) {
    throw new DatiNonValidi(`${etichetta}: usa il pulsante di caricamento per scegliere un'immagine.`);
  }
  return valore;
}

function numeroNonNegativo(valore: unknown, etichetta: string): string {
  const n = typeof valore === "number" ? valore : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
    throw new DatiNonValidi(`${etichetta}: serve un numero, zero o più.`);
  }
  return String(n);
}

/** Per ogni impostazione, la colonna del foglio e il controllo da superare. */
const CAMPI: Record<keyof CompanySettings, { colonna: string; controlla: (v: unknown) => string }> = {
  ragioneSociale: {
    colonna: "RagioneSociale",
    controlla: (v) => rigaDiTesto(v, "Ragione sociale", { max: 150, obbligatorio: false }),
  },
  indirizzo: {
    colonna: "Indirizzo",
    controlla: (v) => rigaDiTesto(v, "Indirizzo sede", { max: 200, obbligatorio: false }),
  },
  partitaIva: {
    colonna: "PartitaIVA",
    controlla: (v) => rigaDiTesto(v, "Partita IVA", { max: 30, obbligatorio: false }),
  },
  telefono: {
    colonna: "Telefono",
    controlla: (v) => rigaDiTesto(v, "Telefono", { max: 60, obbligatorio: false }),
  },
  logoUrl: { colonna: "LogoURL", controlla: (v) => immagine(v, "Logo") },
  firmaDirezioneUrl: { colonna: "FirmaDirezioneURL", controlla: (v) => immagine(v, "Firma") },
  condizioniGenerali: { colonna: "CondizioniGenerali", controlla: (v) => testoLegale(v, "Condizioni generali") },
  informativaPrivacy: { colonna: "InformativaPrivacy", controlla: (v) => testoLegale(v, "Informativa privacy") },
  puntiPerEuro: { colonna: "PuntiPerEuro", controlla: (v) => numeroNonNegativo(v, "Punti per ogni euro speso") },
  sogliaPremioPunti: {
    colonna: "SogliaPremioPunti",
    controlla: (v) => numeroNonNegativo(v, "Punti necessari per il premio"),
  },
  sogliaPremioEuro: { colonna: "SogliaPremioEuro", controlla: (v) => numeroNonNegativo(v, "Valore del premio") },
  regolamentoFedelta: { colonna: "RegolamentoFedelta", controlla: (v) => testoLegale(v, "Regolamento fedeltà") },
  informativaPrivacyFedelta: {
    colonna: "InformativaPrivacyFedelta",
    controlla: (v) => testoLegale(v, "Informativa privacy fedeltà"),
  },
};

/**
 * Aggiorna SOLO le impostazioni presenti in `modifiche` e restituisce
 * quelle risultanti.
 *
 * Prima ogni salvataggio riscriveva tutta la riga con ciò che il browser
 * aveva in memoria: bastava una scheda aperta dal giorno prima, usata per
 * correggere il telefono, per rimettere le vecchie condizioni generali e il
 * vecchio logo senza che nessuno se ne accorgesse. Ora ogni riquadro manda
 * i propri campi e il resto della riga resta com'è, comprese le colonne che
 * questa versione del gestionale non conosce.
 */
export async function aggiornaSettings(modifiche: Record<string, unknown>): Promise<CompanySettings> {
  const chiavi = (Object.keys(CAMPI) as (keyof CompanySettings)[]).filter((k) => modifiche[k] !== undefined);
  if (chiavi.length === 0) throw new DatiNonValidi("Nessuna impostazione da salvare.");
  const nuovi = chiavi.map((k) => ({
    indice: HEADER.indexOf(CAMPI[k].colonna),
    valore: CAMPI[k].controlla(modifiche[k]),
  }));

  const rows = await readSheet(TAB);
  const nomi = rows[0] ?? [];
  // Le colonne che questa versione non conosce si accodano dopo le sue. Una
  // colonna solo rinominata a mano la legge già allineaColonne, per posizione.
  const extra = nomi
    .map((_, i) => i)
    .filter((i) => !HEADER.includes(nomi[i]) && (i >= HEADER.length || nomi.includes(HEADER[i])));
  const riordina = (r: string[]) => [
    ...HEADER.map((_, i) => allineaColonne(nomi, HEADER, r)[i] ?? ""),
    ...extra.map((i) => r[i] ?? ""),
  ];
  const riga = riordina(rows[1] ?? []);
  for (const { indice, valore } of nuovi) riga[indice] = valore;

  await writeSheet(TAB, [[...HEADER, ...extra.map((i) => nomi[i])], riga, ...rows.slice(2).map(riordina)]);
  return daRiga(riga);
}
