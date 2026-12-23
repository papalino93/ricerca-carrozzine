// Filtri e ordinamento dell'elenco Magazzino, tenuti anche nell'indirizzo
// della pagina: così "indietro" e l'aggiornamento della pagina ritrovano
// l'elenco com'era, e un elenco filtrato si può salvare fra i preferiti.

import { AVVISI, haAvviso, type Avviso } from "./device-alerts";
import { ARCHIVE_LABEL, STATUS_LABEL, STATUS_OPTIONS, type Device, type DeviceStatus } from "./device-types";
import { matchesQuery } from "./search-match";

export type Ordine = "codice" | "modello" | "categoria" | "stato" | "cliente" | "rientro" | "recenti";

export const ORDINI: { key: Ordine; label: string }[] = [
  { key: "codice", label: "Codice" },
  { key: "modello", label: "Marca e modello" },
  { key: "categoria", label: "Categoria" },
  { key: "stato", label: "Stato" },
  { key: "cliente", label: "Cliente" },
  { key: "rientro", label: "Rientro previsto" },
  { key: "recenti", label: "Ultimi inseriti" },
];

export interface Filtri {
  q: string;
  /** Vuoto = tutti gli stati. */
  stati: DeviceStatus[];
  /** Null = tutte. */
  categoria: string | null;
  avviso: Avviso | null;
  archiviati: boolean;
  ordine: Ordine;
  inverso: boolean;
}

export const FILTRI_VUOTI: Filtri = {
  q: "",
  stati: [],
  categoria: null,
  avviso: null,
  archiviati: false,
  ordine: "codice",
  inverso: false,
};

export function leggiFiltri(params: Record<string, string | string[] | undefined>): Filtri {
  const uno = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  const stati = uno("stato").split(",");
  const ordine = ORDINI.find((o) => o.key === uno("ordina").replace(/^-/, ""))?.key;
  return {
    q: uno("q"),
    stati: STATUS_OPTIONS.map((o) => o.key).filter((k) => stati.includes(k)),
    categoria: uno("categoria") || null,
    avviso: AVVISI.find((a) => a === uno("avviso")) ?? null,
    archiviati: uno("archiviati") === "1",
    ordine: ordine ?? "codice",
    inverso: Boolean(ordine) && uno("ordina").startsWith("-"),
  };
}

export function scriviFiltri(f: Filtri): string {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.stati.length) p.set("stato", f.stati.join(","));
  if (f.categoria) p.set("categoria", f.categoria);
  if (f.avviso) p.set("avviso", f.avviso);
  if (f.archiviati) p.set("archiviati", "1");
  if (f.ordine !== "codice" || f.inverso) p.set("ordina", `${f.inverso ? "-" : ""}${f.ordine}`);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** "2,10" prima di "10": i codici si leggono come numeri, non come testo. */
const collator = new Intl.Collator("it", { numeric: true, sensitivity: "base" });

/** I valori mancanti restano in fondo in entrambi i versi. */
function confronta(a: string | null, b: string | null, verso: number): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  return collator.compare(a, b) * verso;
}

const POSTO_STATO = Object.fromEntries(STATUS_OPTIONS.map((o, i) => [o.key, String(i)])) as Record<DeviceStatus, string>;

function chiave(d: Device, ordine: Ordine): string | null {
  switch (ordine) {
    case "codice":
      return d.codice;
    case "modello":
      return `${d.marca} ${d.modello}`.trim() || null;
    case "categoria":
      return `${d.categoria} ${d.sottocategoria ?? ""}`.trim() || null;
    case "stato":
      return d.archiviato ? "9" : POSTO_STATO[d.stato];
    case "cliente":
      return d.cliente;
    case "rientro":
      return d.stato === "noleggiato" ? d.alPrevisto : null;
    case "recenti":
      return d.dataInserimento;
  }
}

/** Minuscole e senza accenti: "nicolo" trova "Nicolò". */
function normalizza(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’`]/g, "'");
}

function testoRicerca(d: Device): string {
  return normalizza(
    [
      d.codice,
      d.categoria,
      d.sottocategoria,
      d.marca,
      d.modello,
      d.larghezza,
      d.cliente,
      d.telefono,
      // Anche tutto attaccato: chi legge un numero al telefono non sa dove,
      // nella scheda, è stato messo lo spazio.
      d.telefono?.replace(/\D/g, ""),
      d.contratto,
      d.nota,
      d.archiviato ? ARCHIVE_LABEL[d.archiviato] : STATUS_LABEL[d.stato],
    ]
      .filter((v) => v != null && v !== "")
      .join(" ")
  );
}

export function filtraDispositivi(devices: Device[], f: Filtri, oggi: string): Device[] {
  let trovati = devices.filter((d) => {
    if (d.archiviato && !f.archiviati) return false;
    if (f.categoria && d.categoria !== f.categoria) return false;
    // Un archiviato conserva l'ultimo stato che aveva, ma non è più né
    // disponibile né guasto: con un filtro di stato attivo non c'entra.
    if (f.stati.length && (d.archiviato || !f.stati.includes(d.stato))) return false;
    return !f.avviso || haAvviso(d, f.avviso, oggi);
  });

  const q = normalizza(f.q.trim());
  if (q) {
    // Prima le corrispondenze esatte; gli errori di battitura si perdonano
    // solo se non c'è altro. Altrimenti cercare "CAR-001" mostrava anche
    // CAR-002, CAR-003 e tutti gli altri a una lettera di distanza.
    const parole = q.split(/\s+/);
    const testi = new Map(trovati.map((d) => [d, testoRicerca(d)]));
    const esatti = trovati.filter((d) => parole.every((p) => testi.get(d)!.includes(p)));
    trovati = esatti.length > 0 ? esatti : trovati.filter((d) => matchesQuery(testi.get(d)!, q));
  }

  // "Ultimi inseriti" parte dal più recente: è il verso naturale di quell'ordine.
  const verso = (f.inverso ? -1 : 1) * (f.ordine === "recenti" ? -1 : 1);
  return [...trovati].sort(
    (a, b) =>
      confronta(chiave(a, f.ordine), chiave(b, f.ordine), verso) || collator.compare(a.codice, b.codice)
  );
}

/** Primo codice libero per una nuova scheda, seguendo la numerazione già in
 * uso ("CAR-015" → "CAR-016"). Null se non c'è una serie da seguire. */
export function prossimoCodice(devices: Device[], categoria: string, modello?: string): string | null {
  const serie = (d: Device) => /^(.*?)(\d+)$/.exec(d.codice.trim());
  const simili = devices.filter((d) => d.categoria === categoria);
  // Duplicando una scheda si segue la SUA serie, non la più usata.
  const origine = modello ? devices.find((d) => d.codice === modello) : undefined;
  let prefisso = origine ? serie(origine)?.[1] : undefined;
  if (prefisso === undefined) {
    const conteggi = new Map<string, number>();
    for (const d of simili) {
      const m = serie(d);
      if (m) conteggi.set(m[1], (conteggi.get(m[1]) ?? 0) + 1);
    }
    prefisso = [...conteggi].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  if (prefisso === undefined) return null;
  let massimo = 0;
  let cifre = 1;
  for (const d of devices) {
    const m = serie(d);
    if (!m || m[1].toLowerCase() !== prefisso.toLowerCase()) continue;
    massimo = Math.max(massimo, Number(m[2]));
    if (m[2].startsWith("0")) cifre = Math.max(cifre, m[2].length);
  }
  if (!Number.isSafeInteger(massimo + 1)) return null;
  return `${prefisso}${String(massimo + 1).padStart(cifre, "0")}`;
}
