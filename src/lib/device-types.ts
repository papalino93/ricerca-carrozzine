// Tipi e costanti condivisi tra client e server. Nessuna dipendenza da
// googleapis: questo file può essere importato anche dai componenti client.

import type { TariffaUnita } from "./tariffe-types";

export type DeviceStatus =
  | "disponibile"
  | "noleggiato"
  | "da_pulire"
  | "guasto"
  | "da_verificare";

export const STATUS_OPTIONS: { key: DeviceStatus; label: string }[] = [
  { key: "disponibile", label: "Disponibile" },
  { key: "da_pulire", label: "Da pulire" },
  { key: "noleggiato", label: "Noleggiato" },
  { key: "guasto", label: "Guasto" },
  { key: "da_verificare", label: "Da verificare" },
];

export const STATUS_LABEL: Record<DeviceStatus, string> = Object.fromEntries(
  STATUS_OPTIONS.map((o) => [o.key, o.label])
) as Record<DeviceStatus, string>;

export const STATUS_COLOR: Record<DeviceStatus, string> = {
  disponibile: "#1F7A3D",
  noleggiato: "#2F5A8A",
  da_pulire: "#A34F06",
  guasto: "#B23325",
  da_verificare: "#6B4E93",
};

/**
 * Archiviazione: deliberatamente NON uno stato dentro DeviceStatus.
 * Un dispositivo venduto o rottamato non "torna disponibile" — esce
 * dal ciclo di vita normale, ma la scheda e lo storico noleggi restano
 * intatti (vedi devices.ts archiveDevice/unarchiveDevice). Un valore
 * aggiuntivo dentro DeviceStatus avrebbe richiesto di insegnare a ogni
 * controllo esistente su "stato" a ignorare anche questo caso.
 */
export type ArchiveStatus = "venduto" | "rottamato";

export const ARCHIVE_LABEL: Record<ArchiveStatus, string> = {
  venduto: "Venduto",
  rottamato: "Rottamato",
};

export interface Device {
  /** Identificativo univoco dell'unità (es. codice inventario). */
  codice: string;
  /** Reparto/famiglia del dispositivo (es. Carrozzine, Rollatori, Stampelle...), gestita da Impostazioni → Categorie. */
  categoria: string;
  /** Sottotipo libero all'interno della categoria (es. Autospinta, Transito, Bimbi per le carrozzine). */
  sottocategoria: string | null;
  marca: string;
  modello: string;
  /** Larghezza seduta in cm, se applicabile (può essere assente per dispositivi diversi dalle carrozzine). */
  larghezza: number | null;
  stato: DeviceStatus;
  cliente: string | null;
  telefono: string | null;
  /** Numero contratto del noleggio in corso. */
  contratto: string | null;
  /** Data inizio noleggio, ISO yyyy-mm-dd. */
  dal: string | null;
  /** Data di rientro prevista del noleggio in corso, ISO yyyy-mm-dd (facoltativa). */
  alPrevisto: string | null;
  /** Tariffa (importo + unità) applicata al noleggio in corso: prefillata
   * dal tariffario alla conferma, ma l'operatore può cambiarla per quel
   * singolo noleggio (es. uno sconto). Usata per calcolare il totale sul
   * verbale di restituzione. */
  tariffaApplicata: number | null;
  tariffaUnita: TariffaUnita | null;
  /** Tariffa di consegna e ritiro per il noleggio in corso: prefillata dal
   * tariffario alla conferma, ma modificabile per quel singolo noleggio,
   * come tariffaApplicata. Stampata sul verbale come voce separata. */
  costoConsegna: number | null;
  /** Nota accessoria della tariffa applicata (es. "+ 35€ materassino"),
   * copiata qui dal tariffario al momento del noleggio: testo libero da
   * mostrare al cliente, NON un importo — non entra nel totale calcolato,
   * l'operatore lo applica a mano se serve. */
  notaTariffa: string | null;
  /** Data ultima sanificazione, ISO yyyy-mm-dd. */
  sanificazione: string | null;
  nota: string | null;
  /** Nota del singolo noleggio in corso (es. "consegna al piano 3", "cliente
   * richiede ritiro venerdì"): a differenza di `nota` (annotazione fissa di
   * magazzino), viene azzerata al rientro come cliente/telefono/contratto. */
  notaNoleggio: string | null;
  /** Foto del dispositivo, come data URI (vedi image-to-data-uri.ts). */
  foto: string | null;
  /** Prezzo di acquisto del dispositivo, in euro. */
  prezzoAcquisto: number | null;
  /** Prezzo di ipotetica vendita, in euro. */
  prezzoVendita: number | null;
  /** Non null se il dispositivo è stato archiviato come venduto o rottamato. */
  archiviato: ArchiveStatus | null;
  /** Data in cui l'ausilio è stato noleggiato per la prima volta in assoluto,
   * ISO yyyy-mm-dd. Fissa per tutta la vita dell'ausilio: a differenza di
   * `dal` (che è la data di inizio del noleggio IN CORSO e si azzera a ogni
   * rientro), questa non cambia mai una volta impostata. */
  dataPrimoNoleggio: string | null;
  /** Data di inserimento in magazzino, ISO yyyy-mm-dd: impostata una sola
   * volta alla creazione della scheda, mai più modificata. Serve alle
   * statistiche annuali in Amministrazione (vedi device-stats.ts). */
  dataInserimento: string | null;
  /** Data in cui l'ausilio è stato archiviato come venduto o rottamato
   * (vedi archiveDevice), azzerata se viene ripristinato in magazzino. Serve
   * alle statistiche annuali, separata da `archiviato` perché quel campo da
   * solo non dice IN QUALE anno è avvenuta la vendita. */
  dataArchiviazione: string | null;
}

/** Dispositivo come viaggia nelle risposte "leggere" dell'API (?foto=no):
 * senza l'immagine, ma con una sigla che cambia quando la foto cambia. */
export type DeviceLeggero = Device & { siglaFoto?: string | null };

/**
 * Sigla breve di una foto, uguale su server e browser. Le immagini vivono
 * nella riga del dispositivo (~40.000 caratteri l'una): rimandarle tutte a
 * ogni aggiornamento automatico, una volta al minuto per ogni scheda aperta,
 * significava megabyte ogni volta e, con un centinaio di foto, superare i
 * 4,5 MB che il server può rispondere.
 */
export function siglaFoto(foto: string | null): string | null {
  if (!foto) return null;
  let h = 5381;
  for (let i = 0; i < foto.length; i++) h = ((h * 33) ^ foto.charCodeAt(i)) >>> 0;
  return `${foto.length.toString(36)}-${h.toString(36)}`;
}

/**
 * Rimette nelle schede appena arrivate le foto già presenti a schermo.
 * `mancanti` dice se almeno una foto è nuova o cambiata e va riscaricata.
 */
export function ricongiungiFoto(
  attuali: Device[],
  arrivati: DeviceLeggero[]
): { devices: Device[]; mancanti: boolean } {
  const note = new Map(attuali.map((d) => [d.codice, d.foto]));
  let mancanti = false;
  const devices = arrivati.map(({ siglaFoto: sigla, ...d }) => {
    if (d.foto || !sigla) return d;
    const foto = note.get(d.codice) ?? null;
    if (siglaFoto(foto) !== sigla) mancanti = true;
    return { ...d, foto };
  });
  return { devices, mancanti };
}

/** L'immagine solo se è davvero un'immagine incorporata: un indirizzo
 * incollato a mano nella cella "Foto" non deve far partire richieste verso
 * siti esterni dal computer del negozio. */
export function fotoSicura(foto: string | null): string | null {
  return foto && /^data:image\/(jpeg|png|webp|gif);base64,/i.test(foto) ? foto : null;
}

/* Qui viveva toPublicDevice, che nella pagina di ricerca azzerava telefono,
   numero di noleggio, prezzi e tariffa. È stata rimossa: l'app ha un solo
   livello di accesso (vedi proxy.ts) e chi entra vede comunque tutto da
   /admin, quindi non nascondeva davvero nulla — ma rompeva tre cose:

   - cercare per numero di noleggio dal banco non trovava niente, perché il
     campo su cui cercare era vuoto;
   - risolvendo un "da verificare" dalla ricerca, il salvataggio riscriveva
     i prezzi a vuoto sopra quelli veri, cancellandoli dal foglio;
   - il verbale di restituzione generato da lì restava senza numero di
     noleggio, e quindi irraggiungibile dal Registro. */
