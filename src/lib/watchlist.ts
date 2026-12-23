import type { Device } from "./devices";
import type { CommessaRecord } from "./commesse";
import type { ClientRecord } from "./clients";
import { localDateFromIso, todayIso } from "./dates";
import { normalizzaTesto } from "./search-match";

/** Giorno di calendario in millisecondi, o null se il testo non è una data.
 * Il foglio si può correggere anche a mano: oltre a yyyy-mm-dd si accetta
 * gg/mm/aaaa, e una cella scritta male va ignorata — prima diventava una
 * scadenza "NaN" in cima all'elenco. */
function giorno(data: string | null): number | null {
  if (!data) return null;
  const testo = data.trim();
  let a: number, m: number, g: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(testo);
  const ita = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(testo);
  if (iso) {
    // Con l'ora è un istante UTC: il giorno va letto nel fuso di Scandicci.
    const [, y, mm, dd] = iso;
    if (testo.includes("T") && !Number.isNaN(Date.parse(testo))) {
      [a, m, g] = localDateFromIso(testo).split("-").map(Number);
    } else {
      [a, m, g] = [Number(y), Number(mm), Number(dd)];
    }
  } else if (ita) {
    [g, m, a] = [Number(ita[1]), Number(ita[2]), Number(ita[3])];
  } else {
    return null;
  }
  const t = Date.UTC(a, m - 1, g);
  const d = new Date(t);
  // 31/02 scivolerebbe in silenzio al 3 marzo.
  return d.getUTCMonth() === m - 1 && d.getUTCDate() === g ? t : null;
}

/** Giorni fra oggi e una data: negativo se è già passata, null se la data
 * manca o non è leggibile. */
export function daysUntil(data: string | null): number | null {
  const target = giorno(data);
  const oggi = giorno(todayIso());
  if (target === null || oggi === null) return null;
  return Math.round((target - oggi) / 86_400_000);
}

const gg = (n: number) => (n === 1 ? "1 giorno" : `${n} giorni`);

/** "oggi", "domani", "fra 3 giorni (26/12)". */
function fra(giorni: number, data: string): string {
  if (giorni === 0) return "oggi";
  if (giorni === 1) return "domani";
  const d = new Date(giorno(data) as number);
  const breve = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  return `fra ${gg(giorni)} (${breve})`;
}

/** Oltre questa durata un noleggio entra nella lista di controllo: il
 * contratto può richiedere un rinnovo, una chiusura o un contatto. */
export const NOLEGGIO_LUNGO_GG = 30;

/** Un rientro si segnala da tre giorni prima: il tempo di una telefonata. */
export const RIENTRO_VICINO_GG = 3;

/** Le commesse non hanno più una data di consegna prevista: una scheda
 * dimenticata si riconosce solo da quanto è ferma nello stesso stato. Dopo
 * una settimana chi è stato avvisato e non è passato va richiamato; dopo due
 * settimane senza merce vale la pena sentire il fornitore. */
export const AVVISATA_FERMA_GG = 7;
export const ORDINATA_FERMA_GG = 14;

export interface WatchRow {
  code: string;
  /** Categoria del dispositivo (o tipo di pratica per le commesse, che non
   * hanno un dispositivo): sempre la prima parola accanto al codice, per
   * riconoscere di cosa si tratta senza dover leggere il resto. */
  cat: string;
  /** Cliente, oppure marca e modello per il magazzino fermo. */
  rest: string;
  /** Data, giorni di ritardo o di attesa. Vuoto nei gruppi di magazzino
   * fermo, dove sarebbe la stessa parola dell'intestazione su ogni riga. */
  when: string;
  /** Vero per ciò che è già scaduto: si colora di rosso, per distinguerlo da
   * chi è solo imminente. */
  urgent: boolean;
  href: string;
  /** Dettaglio che aiuta a decidere (cosa ha ordinato, cos'è guasto). */
  nota: string | null;
  /** Numero da chiamare, solo dove la cosa da fare è sentire il cliente. */
  telefono: string | null;
}

export type WatchTone = "urgent" | "broken" | "check" | "clean" | "neutral" | "order";

export interface WatchGroup {
  key: string;
  label: string;
  tone: WatchTone;
  /** Le due metà del lavoro: persone da sentire e ausili da rimettere in
   * circolo. */
  ambito: "clienti" | "magazzino";
  /** Cosa fare con le righe di questo gruppo, in una frase. */
  azione: string;
  rows: WatchRow[];
}

export const AMBITO_LABEL: Record<WatchGroup["ambito"], string> = {
  clienti: "Clienti da sentire",
  magazzino: "Ausili da rimettere in uso",
};

const LABELS: Record<string, string> = {
  scadenze: "Scadenze",
  commesse: "Commesse ferme",
  lunghi: `A noleggio da oltre ${NOLEGGIO_LUNGO_GG} giorni`,
  guasto: "Guasti",
  da_verificare: "Da verificare",
  da_pulire: "Da sanificare",
};

/** Nome di un gruppo dalla chiave nell'indirizzo, anche quando il gruppo è
 * vuoto e quindi non compare nell'elenco. */
export function watchGroupLabel(key: string | undefined): string | null {
  return key && Object.hasOwn(LABELS, key) ? LABELS[key] : null;
}

/** Numero da passare a un link "tel:", o null se non c'è un numero vero. Nel
 * campo si trovano anche due numeri ("055 730 / 333 12"): si chiama il
 * primo. */
export function telHref(telefono: string | null): string | null {
  const primo = (telefono ?? "").split(/[/,;]|\s(?:o|e)\s/)[0].trim();
  const cifre = primo.replace(/\D/g, "");
  if (cifre.length < 6 || cifre.length > 14) return null;
  return `tel:${primo.startsWith("+") ? "+" : ""}${cifre}`;
}

/** Costruisce l'elenco "da tenere d'occhio" al completo, raggruppato per
 * motivo: prima le persone da sentire, dalla scadenza più urgente, poi il
 * magazzino fermo. Un gruppo vuoto non compare. Non applica limiti: sta a
 * chi chiama decidere quante righe mostrare (la home ne mostra un'anteprima,
 * la pagina dedicata tutte).
 *
 * `clients` serve solo a recuperare il telefono quando sul noleggio o sulla
 * scheda non è stato scritto. */
export function buildWatchGroups(
  devices: Device[],
  commesse: CommessaRecord[],
  clients: ClientRecord[] = []
): WatchGroup[] {
  const attivi = devices.filter((d) => !d.archiviato);
  const rubrica = new Map(
    clients.map((c) => [chiaveNome(c.nome), c.telefono || c.cellulare] as const)
  );
  const telefonoDi = (nome: string | null, scritto: string | null) =>
    scritto || (nome ? (rubrica.get(chiaveNome(nome)) ?? null) : null);

  const rigaAusilio = (d: Device, when: string, urgent: boolean): WatchRow => ({
    code: d.codice,
    cat: d.categoria,
    rest: d.cliente ?? "—",
    when,
    urgent,
    href: `/noleggi?q=${encodeURIComponent(d.codice)}`,
    nota: [d.marca, d.modello].filter(Boolean).join(" ") || null,
    telefono: telefonoDi(d.cliente, d.telefono),
  });
  const rigaCommessa = (c: CommessaRecord, when: string, urgent: boolean): WatchRow => ({
    code: c.numero,
    cat: c.riparazione && !c.vendita ? "Riparazione" : "Commessa",
    rest: c.cliente,
    when,
    urgent,
    href: `/commesse?q=${encodeURIComponent(c.numero)}`,
    // Su una scheda solo ordinata chi va sentito è il fornitore.
    nota:
      [c.richiesteParticolari, c.stato === "in_lavorazione" ? c.fornitore : null]
        .filter(Boolean)
        .join(" · ") || null,
    telefono: telefonoDi(c.cliente, c.telefono || c.cellulare),
  });

  // 1. Scadenze vere: rientri oltre la data concordata e, sulle schede che
  //    ancora la riportano, la consegna prevista. Fra loro si ordinano per
  //    urgenza; a parità di giorno prima i rientri.
  const scadenze: { row: WatchRow; rank: number }[] = [];

  // Una stessa cosa può ricadere in più casi (fuori data E in noleggio da
  // mesi): va segnalata una volta sola, con il motivo più grave.
  const ausiliGia = new Set<string>();
  const commesseGia = new Set<string>();

  for (const d of attivi) {
    if (d.stato !== "noleggiato") continue;
    const giorni = daysUntil(d.alPrevisto);
    if (giorni === null || giorni > RIENTRO_VICINO_GG) continue;
    ausiliGia.add(d.codice);
    const when = giorni < 0 ? `scaduto da ${gg(-giorni)}` : `rientro ${fra(giorni, d.alPrevisto as string)}`;
    scadenze.push({ row: rigaAusilio(d, when, giorni <= 0), rank: giorni - 0.5 });
  }

  for (const c of commesse) {
    if (c.stato === "ritirata") continue;
    const giorni = daysUntil(c.consegnaPrevista);
    if (giorni === null || giorni > 7) continue;
    commesseGia.add(c.numero);
    const when =
      giorni < 0 ? `in ritardo di ${gg(-giorni)}` : `consegna ${fra(giorni, c.consegnaPrevista as string)}`;
    scadenze.push({ row: rigaCommessa(c, when, giorni <= 0), rank: giorni });
  }
  scadenze.sort((a, b) => a.rank - b.rank);

  // 2. Commesse ferme: prima chi è stato avvisato e non è passato (la merce
  //    è già in negozio), poi gli ordini che non arrivano.
  const ferme = commesse
    .filter((c) => c.stato !== "ritirata" && !commesseGia.has(c.numero))
    .map((c) => {
      const avvisata = c.stato === "pronta";
      const da = daysUntil((avvisata ? c.prontaIl : null) || c.dataOrdine || c.creata || null);
      return { c, avvisata, giorni: da === null ? null : -da };
    })
    .filter(
      (x): x is typeof x & { giorni: number } =>
        x.giorni !== null && x.giorni > (x.avvisata ? AVVISATA_FERMA_GG : ORDINATA_FERMA_GG)
    )
    .sort((a, b) => Number(b.avvisata) - Number(a.avvisata) || b.giorni - a.giorni)
    .map(({ c, avvisata, giorni }) =>
      rigaCommessa(c, `${avvisata ? "avvisata" : "ordinata"} da ${gg(giorni)}`, false)
    );

  // 3. Noleggi fuori da molto tempo: non sono un errore, ma prima o poi
  //    vanno richiamati. Prima i più vecchi.
  const lunghi = attivi
    .filter((d) => d.stato === "noleggiato" && !ausiliGia.has(d.codice))
    .map((d) => ({ d, giorni: -(daysUntil(d.dal) ?? 0) }))
    .filter((x) => x.giorni > NOLEGGIO_LUNGO_GG)
    .sort((a, b) => b.giorni - a.giorni)
    .map(({ d, giorni }) => rigaAusilio(d, `da ${gg(giorni)}`, false));

  // 4. Magazzino fermo: ausili che esistono ma non si possono noleggiare
  //    finché qualcuno non ci mette mano. Sono lavoro arretrato e, a
  //    differenza dei noleggi, nessuna scadenza li farà emergere da soli.
  const fermi = (stato: "guasto" | "da_verificare" | "da_pulire"): WatchRow[] =>
    attivi
      .filter((d) => d.stato === stato)
      .map((d) => ({
        ...rigaAusilio(d, "", false),
        rest: [d.marca, d.modello].filter(Boolean).join(" "),
        nota: d.nota,
        telefono: null,
      }));

  const groups: Omit<WatchGroup, "label">[] = [
    {
      key: "scadenze",
      tone: "urgent",
      ambito: "clienti",
      azione: "Chiama il cliente: rinnovo, ritiro o consegna.",
      rows: scadenze.map((s) => s.row),
    },
    {
      key: "commesse",
      tone: "order",
      ambito: "clienti",
      azione: "Avvisate: richiama il cliente. Ordinate: senti il fornitore.",
      rows: ferme,
    },
    {
      key: "lunghi",
      tone: "neutral",
      ambito: "clienti",
      azione: "Senti se l'ausilio serve ancora.",
      rows: lunghi,
    },
    {
      key: "guasto",
      tone: "broken",
      ambito: "magazzino",
      azione: "Da riparare o mandare in assistenza.",
      rows: fermi("guasto"),
    },
    {
      key: "da_verificare",
      tone: "check",
      ambito: "magazzino",
      azione: "Controlla che funzionino e segna l'esito.",
      rows: fermi("da_verificare"),
    },
    {
      key: "da_pulire",
      tone: "clean",
      ambito: "magazzino",
      azione: "Dopo la pulizia segnali come sanificati.",
      rows: fermi("da_pulire"),
    },
  ];

  return groups.filter((g) => g.rows.length > 0).map((g) => ({ ...g, label: LABELS[g.key] }));
}

const chiaveNome = (nome: string) => normalizzaTesto(nome).trim().replace(/\s+/g, " ");
