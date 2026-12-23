import "server-only";
import { parseNumero } from "./importo";
import { appendRow, readSheet, writeSheet } from "./sheets";
import { nextNumeroCommessa } from "./counter";
import { adjustClientPunti, normalizeName, upsertClient } from "./clients";
import { getSettings } from "./settings";
import { todayIso } from "./dates";
import { ErroreCommessa, type CampiCommessa, type PatchCommessa } from "./commesse-validazione";
import type { CommessaRecord } from "./commesse-types";

export type { CommessaRecord } from "./commesse-types";

const TAB = "Commesse";
const HEADER = [
  "Numero",
  "Cliente",
  "Indirizzo",
  "Telefono",
  "Cellulare",
  "Vendita",
  "Riparazione",
  "Operatore",
  "Fornitore",
  "NumeroOrdineCliente",
  "RichiesteParticolari",
  "DataOrdine",
  "ConsegnaPrevista",
  "Acconto",
  "Saldo",
  "RichiestaMedica",
  "Documentazione",
  "DocumentazioneDiagnostica",
  "Altro",
  "ControlloFinale",
  "NoteChiusura",
  "ProntaIl",
  "RitirataIl",
  "Stato",
  "Creata",
  "PuntiAssegnati",
];

const bool = (v: string) => v === "1" || v.toLowerCase() === "true";
const num = parseNumero;

function toCommessa(row: string[]): CommessaRecord {
  const [
    numero,
    cliente,
    indirizzo,
    telefono,
    cellulare,
    vendita,
    riparazione,
    operatore,
    fornitore,
    numeroOrdineCliente,
    richiesteParticolari,
    dataOrdine,
    consegnaPrevista,
    acconto,
    saldo,
    richiestaMedica,
    documentazione,
    documentazioneDiagnostica,
    altro,
    controlloFinale,
    noteChiusura,
    prontaIl,
    ritirataIl,
    stato,
    creata,
    puntiAssegnati,
  ] = row;
  return {
    numero: numero ?? "",
    cliente: cliente ?? "",
    indirizzo: indirizzo || null,
    telefono: telefono || null,
    cellulare: cellulare || null,
    vendita: bool(vendita ?? ""),
    riparazione: bool(riparazione ?? ""),
    operatore: operatore || null,
    fornitore: fornitore || null,
    numeroOrdineCliente: numeroOrdineCliente || null,
    richiesteParticolari: richiesteParticolari || null,
    dataOrdine: dataOrdine || null,
    consegnaPrevista: consegnaPrevista || null,
    acconto: num(acconto ?? ""),
    saldo: num(saldo ?? ""),
    richiestaMedica: bool(richiestaMedica ?? ""),
    documentazione: bool(documentazione ?? ""),
    documentazioneDiagnostica: bool(documentazioneDiagnostica ?? ""),
    altro: bool(altro ?? ""),
    controlloFinale: controlloFinale === "ok" || controlloFinale === "problema" ? controlloFinale : null,
    noteChiusura: noteChiusura || null,
    prontaIl: prontaIl || null,
    ritirataIl: ritirataIl || null,
    stato: stato === "pronta" || stato === "ritirata" ? stato : "in_lavorazione",
    creata: creata || "",
    puntiAssegnati: bool(puntiAssegnati ?? ""),
  };
}

function toRow(c: CommessaRecord): string[] {
  return [
    c.numero,
    c.cliente,
    c.indirizzo ?? "",
    c.telefono ?? "",
    c.cellulare ?? "",
    c.vendita ? "1" : "",
    c.riparazione ? "1" : "",
    c.operatore ?? "",
    c.fornitore ?? "",
    c.numeroOrdineCliente ?? "",
    c.richiesteParticolari ?? "",
    c.dataOrdine ?? "",
    c.consegnaPrevista ?? "",
    c.acconto != null ? String(c.acconto) : "",
    c.saldo != null ? String(c.saldo) : "",
    c.richiestaMedica ? "1" : "",
    c.documentazione ? "1" : "",
    c.documentazioneDiagnostica ? "1" : "",
    c.altro ? "1" : "",
    c.controlloFinale ?? "",
    c.noteChiusura ?? "",
    c.prontaIl ?? "",
    c.ritirataIl ?? "",
    c.stato,
    c.creata,
    c.puntiAssegnati ? "1" : "",
  ];
}

async function readCommesse(): Promise<CommessaRecord[]> {
  const rows = await readSheet(TAB);
  return rows.slice(1).filter((row) => row.length > 0 && row[0]).map(toCommessa);
}

/** Più recenti prima. Un numero non leggibile (cella toccata a mano) va in
 * fondo, invece di rendere imprevedibile l'ordine di tutte le altre. */
function ordinate(commesse: CommessaRecord[]): CommessaRecord[] {
  return [...commesse].sort((a, b) => (Number(b.numero) || 0) - (Number(a.numero) || 0));
}

/** Elenco commesse, più recenti prima. */
export async function listCommesse(): Promise<CommessaRecord[]> {
  return ordinate(await readCommesse());
}

/**
 * Una scrittura alla volta. Ogni modifica rilegge la tab e la riscrive
 * intera: due richieste sovrapposte leggerebbero lo stesso contenuto e la
 * seconda cancellerebbe la modifica della prima. La fila vale dentro la
 * stessa istanza del server, che al banco è il caso normale; fra istanze
 * diverse Google Sheets non offre un blocco, e il rischio resta.
 */
let fila: Promise<unknown> = Promise.resolve();

function inFila<T>(operazione: () => Promise<T>): Promise<T> {
  // Se chi sta davanti resta appeso (Google che non risponde mai) non deve
  // bloccare tutti gli altri: dopo un po' si passa comunque.
  let timer: ReturnType<typeof setTimeout>;
  const limite = new Promise((r) => {
    timer = setTimeout(r, 20_000);
  });
  const risultato = Promise.race([fila, limite]).then(() => {
    clearTimeout(timer);
    return operazione();
  });
  fila = risultato.catch(() => undefined);
  return risultato;
}

/** Corregge il nome cliente su tutte le commesse (aperte e già chiuse),
 * quando il nome viene rinominato in anagrafica (vedi renameClient in
 * clients.ts). A differenza dei dispositivi, qui il collegamento resta
 * anche a commessa conclusa: va corretto ovunque, non solo su quelle in
 * lavorazione. */
export async function renameCommesseCliente(nomeAttuale: string, nuovoNome: string): Promise<number> {
  return inFila(async () => {
    const commesse = await readCommesse();
    const target = normalizeName(nomeAttuale);
    let count = 0;
    for (const c of commesse) {
      if (normalizeName(c.cliente) === target) {
        c.cliente = nuovoNome;
        count++;
      }
    }
    if (count > 0) await writeSheet(TAB, [HEADER, ...commesse.map(toRow)]);
    return count;
  });
}

/** Finestra in cui una commessa identica in tutto è un secondo invio della
 * stessa, non un nuovo ordine. */
const DOPPIO_INVIO_MS = 5 * 60_000;

/** Tutti i campi compilati a mano, per riconoscere un doppio invio. */
function impronta(c: CampiCommessa): string {
  return toRow({ ...c, numero: "", stato: "in_lavorazione", creata: "", puntiAssegnati: false }).join("\u0000");
}

export async function createCommessa(
  input: CampiCommessa
): Promise<{ commessa: CommessaRecord; commesse: CommessaRecord[]; giaPresente: boolean }> {
  const esito = await inFila(async () => {
    const commesse = await readCommesse();

    // Capita con la rete del telefono: la commessa si salva, la risposta si
    // perde, l'operatore vede un errore e ripreme. Ritrovarla è meglio che
    // registrarla due volte con due numeri.
    const firma = impronta(input);
    const gemella = commesse.find(
      (c) =>
        c.stato === "in_lavorazione" && Date.now() - Date.parse(c.creata) < DOPPIO_INVIO_MS && impronta(c) === firma
    );
    if (gemella) return { commessa: gemella, commesse: ordinate(commesse), giaPresente: true };

    let numero = await nextNumeroCommessa();
    if (commesse.some((c) => c.numero === numero)) {
      // Contatore rimasto indietro (tab "Contatori" cancellata o ripristinata
      // da un backup): due schede con lo stesso numero si pesterebbero i
      // piedi a ogni modifica, quindi si riparte dal più alto in uso.
      numero = String(Math.max(...commesse.map((c) => Number(c.numero) || 0)) + 1);
    }
    const commessa: CommessaRecord = {
      ...input,
      numero,
      stato: "in_lavorazione",
      creata: new Date().toISOString(),
      puntiAssegnati: false,
    };
    // Accodata, non riscritta con tutta la tab: così due commesse aperte
    // nello stesso momento da due postazioni non si cancellano a vicenda.
    await appendRow(TAB, toRow(commessa), HEADER);
    return { commessa, commesse: ordinate([...commesse, commessa]), giaPresente: false };
  });

  if (!esito.giaPresente) {
    try {
      // Registra subito il cliente in anagrafica (nome + telefono), invece di
      // aspettare il ritiro con saldo (vedi adjustClientPunti più sotto): così
      // compare in Clienti dal momento in cui si prende l'ordine, non da
      // quando lo va a ritirare. Best-effort, come rentDevice: un problema qui
      // non deve impedire la creazione della commessa già andata a buon fine.
      await upsertClient({
        nome: esito.commessa.cliente,
        telefono: esito.commessa.telefono || esito.commessa.cellulare,
        contratto: null,
        dal: null,
      });
    } catch {
      // best-effort
    }
  }
  return esito;
}

/** Punti che spettano per un saldo. Conti in centesimi: in virgola mobile
 * certi prodotti esatti finiscono un soffio sotto l'intero, e l'arrotondamento
 * per difetto si mangerebbe un punto. */
function puntiPer(saldo: number | null, puntiPerEuro: number): number {
  return Math.floor((Math.round(Math.max(0, saldo ?? 0) * 100) * puntiPerEuro) / 100 + 1e-6);
}

const ORDINE_STATI: CommessaRecord["stato"][] = ["in_lavorazione", "pronta", "ritirata"];

/**
 * Allinea le date allo stato quando lo stato cambia: andando avanti si segna
 * il giorno (salvo che sia stato indicato a mano), tornando indietro si
 * tolgono le date delle tappe non più raggiunte. Prima restavano, e una
 * scheda riaperta e riconsegnata un mese dopo teneva la data vecchia.
 */
function conDateDiStato(prev: CommessaRecord, patch: PatchCommessa): CommessaRecord {
  const next = { ...prev, ...patch };
  if (next.stato === prev.stato) return next;
  const avanti = ORDINE_STATI.indexOf(next.stato) > ORDINE_STATI.indexOf(prev.stato);
  if (next.stato === "ritirata") {
    next.ritirataIl = patch.ritirataIl ?? todayIso();
  } else {
    next.ritirataIl = null;
    if (next.stato === "pronta") next.prontaIl = patch.prontaIl ?? (avanti ? null : prev.prontaIl) ?? todayIso();
    else next.prontaIl = null;
  }
  return next;
}

/** I punti non sono partiti: si rimette la scheda com'era, così il prossimo
 * tentativo li riprova. Se nemmeno questo riesce, chi è al banco deve
 * sapere che i punti vanno sistemati a mano. */
async function annullaPerPunti(prev: CommessaRecord, punti: number): Promise<never> {
  try {
    // Riletta, non l'elenco di prima: la scrittura appena fatta può aver
    // incluso modifiche di un'altra postazione, che qui andrebbero perse.
    const commesse = await readCommesse();
    await writeSheet(TAB, [HEADER, ...commesse.map((c) => toRow(c.numero === prev.numero ? prev : c))]);
  } catch {
    throw new ErroreCommessa(
      `Commessa n. ${prev.numero} salvata, ma i punti fedeltà di ${prev.cliente} non sono stati aggiornati (${punti > 0 ? "+" : ""}${punti}): correggili dalla sua scheda.`,
      500
    );
  }
  throw new ErroreCommessa(
    "Non è stato possibile aggiornare i punti fedeltà, quindi la commessa non è stata modificata: riprova tra poco.",
    503
  );
}

export async function updateCommessa(numero: string, patch: PatchCommessa): Promise<CommessaRecord[]> {
  return inFila(async () => {
    const commesse = await readCommesse();
    const idx = commesse.findIndex((c) => c.numero === numero);
    if (idx === -1) throw new ErroreCommessa(`Commessa n. ${numero} non trovata: forse è stata eliminata`, 404);
    const prev = commesse[idx];
    let next = conDateDiStato(prev, patch);

    // Non si può togliere l'ultimo recapito; una scheda vecchia che non
    // l'aveva resta però modificabile.
    if (!next.telefono && !next.cellulare && (prev.telefono || prev.cellulare)) {
      throw new ErroreCommessa("Serve almeno un telefono o un cellulare");
    }

    let punti = 0;
    if (next.stato === "ritirata" && !next.puntiAssegnati && next.saldo && next.saldo > 0) {
      // Al passaggio a "ritirata" (una volta sola per commessa, vedi
      // puntiAssegnati) il saldo pagato genera punti fedeltà al cliente: è il
      // momento in cui ha effettivamente pagato e ritirato, corrisponde a una
      // "vendita" nel sistema fedeltà attuale.
      punti = puntiPer(next.saldo, (await getSettings()).puntiPerEuro);
      next = { ...next, puntiAssegnati: true };
    } else if (
      // Saldo corretto DOPO che i punti erano già stati accreditati (es. una
      // cifra digitata male al ritiro): accredita solo la differenza, così il
      // totale del cliente resta coerente con quanto ha davvero pagato senza
      // riassegnare due volte l'intero importo.
      //
      // Volutamente NON limitato allo stato "ritirata": una scheda riportata
      // indietro conserva puntiAssegnati, quindi una correzione fatta in quel
      // momento non verrebbe mai recuperata — né subito né al successivo
      // ritiro, che trova già il saldo aggiornato.
      next.puntiAssegnati &&
      normalizeName(prev.cliente) === normalizeName(next.cliente) &&
      (next.saldo ?? 0) !== (prev.saldo ?? 0)
    ) {
      const { puntiPerEuro } = await getSettings();
      punti = puntiPer(next.saldo, puntiPerEuro) - puntiPer(prev.saldo, puntiPerEuro);
    }

    // Prima la scheda, poi i punti: quasi sempre un guasto di Google ferma già
    // la prima scrittura, e allora non è successo niente e si può riprovare.
    // Al contrario, punti accreditati e scheda non salvata vorrebbe dire
    // accreditarli una seconda volta al nuovo tentativo.
    commesse[idx] = next;
    await writeSheet(TAB, [HEADER, ...commesse.map(toRow)]);
    if (punti !== 0) {
      try {
        await adjustClientPunti(next.cliente, punti);
      } catch {
        await annullaPerPunti(prev, punti);
      }
    }
    return ordinate(commesse);
  });
}

export async function deleteCommessa(numero: string): Promise<CommessaRecord[]> {
  return inFila(async () => {
    const commesse = await readCommesse();
    const remaining = commesse.filter((c) => c.numero !== numero);
    if (remaining.length === commesse.length) {
      throw new ErroreCommessa(`Commessa n. ${numero} non trovata: forse è già stata eliminata`, 404);
    }
    await writeSheet(TAB, [HEADER, ...remaining.map(toRow)]);
    return ordinate(remaining);
  });
}
