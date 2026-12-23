import { CAMPI_ANAGRAFICA, type AnagraficaPatch } from "./client-names";

/** Lettura dell'export CSV dei clienti: solo testo → righe, senza toccare
 * l'anagrafica (quello lo fa importClientsCsv in clients.ts). */

export type RigaCsvCliente = { nome: string; fidelity: string } & AnagraficaPatch;

/** Virgola (fedelta.store), punto e virgola (Excel in italiano) o tab: si
 * sceglie quello che compare di più nella riga di intestazione. */
function separatore(src: string): string {
  const intestazione = src.slice(0, src.search(/\r|\n|$/)).replace(/"[^"]*"/g, "");
  const conta = (sep: string) => intestazione.split(sep).length;
  return [",", ";", "\t"].reduce((a, b) => (conta(b) > conta(a) ? b : a));
}

/** Righe minime di un CSV, gestendo campi tra virgolette con separatori,
 * virgolette doppie escaped (""), e newline interne. Basta per i formati
 * che ci servono, senza aggiungere una dipendenza per questo. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const sep = separatore(src);
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch !== '"') field += ch;
      else if (src[i + 1] === '"') {
        field += '"';
        i++;
      } else inQuotes = false;
    } else if (ch === '"' && field.trim() === "") {
      // Solo a inizio campo: una virgoletta in mezzo (Via "Roma") è testo.
      field = "";
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

type Colonna = Exclude<keyof RigaCsvCliente, "nome"> | "cognomeENome";

/** Intestazioni riconosciute, già senza accenti e in minuscolo. */
const COLONNE: Record<string, Colonna> = {
  "cognome e nome": "cognomeENome",
  "nome e cognome": "cognomeENome",
  nominativo: "cognomeENome",
  cliente: "cognomeENome",
  "ragione sociale": "cognomeENome",
  categoria: "categoria",
  cognome: "cognome",
  nome: "nomeProprio",
  fidelity: "fidelity",
  tessera: "fidelity",
  email: "email",
  "e mail": "email",
  indirizzo: "indirizzo",
  cap: "cap",
  localita: "localita",
  comune: "localita",
  citta: "localita",
  provincia: "provincia",
  telefono: "telefono",
  cellulare: "cellulare",
  sesso: "sesso",
  "data di nascita": "dataNascita",
  "data nascita": "dataNascita",
  "luogo di nascita": "luogoNascita",
  "codice fiscale": "codiceFiscale",
  cf: "codiceFiscale",
};

function chiaveIntestazione(h: string): string {
  return h
    .normalize("NFD")
    .replace(/[\u0300-\u036f']/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();
}

export function leggiCsvClienti(csvText: string): {
  righe: RigaCsvCliente[];
  scartati: number;
  colonneIgnorate: string[];
  errore: string | null;
} {
  const vuoto = { righe: [], scartati: 0, colonneIgnorate: [] };
  if (csvText.startsWith("PK")) {
    return { ...vuoto, errore: "Questo è un file Excel (.xlsx): aprilo e salvalo come CSV, poi riprova." };
  }
  const rows = parseCsv(csvText);
  if (rows.length === 0) return { ...vuoto, errore: "Il file è vuoto." };

  const posizione = new Map<Colonna, number>();
  const colonneIgnorate: string[] = [];
  rows[0].forEach((h, i) => {
    const colonna = COLONNE[chiaveIntestazione(h)];
    if (colonna && !posizione.has(colonna)) posizione.set(colonna, i);
    else if (h.trim()) colonneIgnorate.push(h.trim());
  });
  // "Nome" da solo, senza "Cognome", contiene il nome completo.
  if (posizione.has("nomeProprio") && !posizione.has("cognome") && !posizione.has("cognomeENome")) {
    posizione.set("cognomeENome", posizione.get("nomeProprio")!);
    posizione.delete("nomeProprio");
  }
  if (!posizione.has("cognomeENome") && !posizione.has("cognome")) {
    return {
      ...vuoto,
      errore:
        "Non trovo la colonna con il nome dei clienti: la prima riga del file deve contenere «Cognome e Nome» oppure «Cognome» e «Nome».",
    };
  }

  const righe: RigaCsvCliente[] = [];
  let scartati = 0;
  for (const row of rows.slice(1)) {
    const get = (colonna: Colonna) => {
      const i = posizione.get(colonna);
      return i == null ? "" : (row[i] ?? "").trim();
    };
    const nome = get("cognomeENome") || [get("cognome"), get("nomeProprio")].filter(Boolean).join(" ");
    // Riga modello/placeholder senza dati veri (es. "A A", ogni parola di
    // una sola lettera): controllato sulle parole del nome effettivo, così
    // funziona anche con l'export a colonna unica "Cognome e Nome".
    const parole = nome.split(/\s+/).filter(Boolean);
    if (parole.every((w) => w.length <= 1) || nome.length > 120) {
      scartati++;
      continue;
    }
    const riga: RigaCsvCliente = { nome, fidelity: get("fidelity").slice(0, 60) };
    for (const colonna of posizione.keys()) {
      if (colonna === "cognomeENome" || colonna === "fidelity") continue;
      const valore = get(colonna);
      // Un campo fuori misura (colonne sfasate nel file) non deve far fallire
      // tutto l'import: si salta quel campo.
      if (valore && valore.length <= CAMPI_ANAGRAFICA[colonna]) riga[colonna] = valore;
    }
    righe.push(riga);
  }
  return { righe, scartati, colonneIgnorate, errore: null };
}

/** Testo del file: UTF-8 se lo è davvero, altrimenti la codifica di Excel per
 * Windows. Senza, "Nicolò" diventava "Nicol�" e non veniva abbinato. */
export function decodificaCsv(bytes: ArrayBuffer): string {
  const inizio = new Uint8Array(bytes.slice(0, 2));
  if (inizio[0] === 0xff && inizio[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
