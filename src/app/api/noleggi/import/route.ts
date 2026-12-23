import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { listClients } from "@/lib/clients";
import { todayIso } from "@/lib/dates";
import { listDevices, saveAllDevices, type Device } from "@/lib/devices";
import { appendHistoryEvents, listHistory } from "@/lib/history";
import {
  applicaPiano,
  calcolaPiano,
  fmtDataIt,
  MAX_BYTE_RICHIESTA,
  validaRichiesta,
  type OpzioniImport,
  type Piano,
  type PianoCompleto,
  type RigaImport,
} from "@/lib/noleggi-import";
import { readSheet } from "@/lib/sheets";
import { createSnapshot } from "@/lib/snapshot";

export const runtime = "nodejs";
// Come /api/backup: alla conferma viene fatta prima una copia di tutto il gestionale.
export const maxDuration = 60;
// Le letture del foglio passano da una cache che, dopo una pausa, restituisce
// prima il dato vecchio e solo dopo lo aggiorna (vedi readValuesCached in
// sheets.ts). Va bene per mostrare una pagina, non per riscrivere l'intero
// magazzino: qui si legge sempre direttamente da Google.
export const fetchCache = "force-no-store";

const TAB_STORICO = "Storico";

const errore = (messaggio: string, status: number) => NextResponse.json({ error: messaggio }, { status });
const messaggio = (err: unknown) => (err instanceof Error && err.message ? err.message : "errore imprevisto");

/** Il magazzino senza le foto: pesano molto e cambiarne una non tocca i noleggi. */
const senzaFoto = (devices: Device[]) => devices.map((d) => ({ ...d, foto: null }));

function calcolaImpronta(devices: Device[], piano: PianoCompleto): string {
  const { dopo, eventi, ...visibile } = piano;
  return createHash("sha256")
    .update(JSON.stringify([senzaFoto(devices), senzaFoto([...dopo.values()]), [...eventi], visibile]))
    .digest("hex");
}

async function calcola(righe: RigaImport[], opzioni: OpzioniImport) {
  const [devices, storico, categorie, clienti, contatori] = await Promise.all([
    listDevices(),
    listHistory(),
    // Non listCategories: se la tab è vuota la riempie, e l'anteprima non deve scrivere nulla.
    readSheet("Categorie"),
    listClients(),
    readSheet("Contatori"),
  ]);
  const contatore = Number(contatori.find((r) => r[0] === "numeroNoleggio")?.[1]);
  const piano = calcolaPiano(
    righe,
    {
      devices,
      eventi: storico,
      categorie: categorie.slice(1).map((r) => r[0] ?? ""),
      clienti: clienti.map((c) => c.nome),
      prossimoNumeroNoleggio: Number.isFinite(contatore) ? contatore + 1 : null,
      oggi: todayIso(),
    },
    opzioni
  );
  return { devices, storico, piano, impronta: calcolaImpronta(devices, piano) };
}

const pubblico = (piano: PianoCompleto): Piano => {
  const { righe, mancanti, statiSconosciuti, categorieSconosciute, tariffeSenzaUnita, avvisiGenerali, categorie } = piano;
  return { righe, mancanti, statiSconosciuti, categorieSconosciute, tariffeSenzaUnita, avvisiGenerali, categorie };
};

const CAMBIATO =
  "Nel frattempo qualcuno ha modificato i dati del gestionale. Non è stato scritto nulla: ricontrolla l'anteprima aggiornata e conferma di nuovo.";
const TROPPO = "Il file contiene troppi dati per un solo caricamento: dividilo in due file.";

/**
 * azione "anteprima": calcola cosa cambierebbe, senza scrivere.
 * azione "conferma": rifà lo stesso calcolo sui dati freschi e scrive solo se
 * il risultato è identico a quello mostrato (stessa impronta).
 */
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTE_RICHIESTA) return errore(TROPPO, 413);
  if (!req.headers.get("content-type")?.includes("application/json")) return errore("Richiesta non valida.", 415);

  const testo = await req.text();
  if (Buffer.byteLength(testo) > MAX_BYTE_RICHIESTA) return errore(TROPPO, 413);
  let body: Record<string, unknown>;
  let righe: RigaImport[];
  let opzioni: OpzioniImport;
  try {
    body = JSON.parse(testo);
  } catch {
    return errore("Richiesta non valida.", 400);
  }
  try {
    ({ righe, opzioni } = validaRichiesta(body));
  } catch (err) {
    return errore(messaggio(err), 400);
  }

  if (body.azione === "anteprima") {
    try {
      const { piano, impronta } = await calcola(righe, opzioni);
      return NextResponse.json({ piano: pubblico(piano), impronta });
    } catch (err) {
      return errore(`Non riesco a leggere i dati del gestionale: ${messaggio(err)}`, 500);
    }
  }
  if (body.azione !== "conferma") return errore("Richiesta non valida.", 400);

  const { impronta, escluse, daVerificare } = body;
  if (
    typeof impronta !== "string" ||
    !Array.isArray(escluse) || !escluse.every((n) => Number.isInteger(n)) ||
    !Array.isArray(daVerificare) || !daVerificare.every((c) => typeof c === "string")
  )
    return errore("Richiesta non valida.", 400);
  const righeEscluse = new Set<number>(escluse);
  const codiciDaVerificare = new Set<string>(daVerificare);

  // 1. I dati sono ancora quelli dell'anteprima?
  let prima: Awaited<ReturnType<typeof calcola>>;
  try {
    prima = await calcola(righe, opzioni);
  } catch (err) {
    return errore(`Non è stato scritto nulla: non riesco a leggere i dati del gestionale (${messaggio(err)}).`, 500);
  }
  if (prima.impronta !== impronta) return errore(CAMBIATO, 409);
  const previsto = applicaPiano(prima.devices, prima.piano, righeEscluse, codiciDaVerificare);
  if (previsto.cambiati === 0 && previsto.eventi.length === 0) return errore("Non c'è niente da scrivere: è già tutto a posto.", 400);

  // 2. Copia di sicurezza. createSnapshot non fallisce se UNA tab non si
  // legge: lo dice nel risultato, e qui basta quello per fermarsi.
  try {
    const copia = await createSnapshot();
    const nonSalvate = copia.tabs.filter((t) => t.errore).map((t) => t.tab);
    if (nonSalvate.length > 0) throw new Error(`parti non salvate: ${nonSalvate.join(", ")}`);
    const righeSalvate = (tab: string) => copia.tabs.find((t) => t.tab === tab)?.righe ?? 0;
    if (righeSalvate("Dispositivi") < prima.devices.length || righeSalvate(TAB_STORICO) < prima.storico.length)
      throw new Error("la copia risulta incompleta");
  } catch (err) {
    return errore(`Non è stato scritto nulla: la copia di sicurezza non è riuscita (${messaggio(err)}). Riprova tra qualche minuto.`, 500);
  }

  // 3. La copia richiede qualche secondo: si ricontrolla un attimo prima di scrivere.
  let ora: Awaited<ReturnType<typeof calcola>>;
  try {
    ora = await calcola(righe, opzioni);
  } catch (err) {
    return errore(`Non è stato scritto nulla: non riesco a leggere i dati del gestionale (${messaggio(err)}).`, 500);
  }
  if (ora.impronta !== impronta) return errore(CAMBIATO, 409);
  const esito = applicaPiano(ora.devices, ora.piano, righeEscluse, codiciDaVerificare);

  // 4. Magazzino: una sola scrittura. Può fallire anche perché qualcuno ha
  // toccato le stesse righe nell'ultimo istante: in ogni caso non è riuscita.
  if (esito.cambiati > 0) {
    try {
      await saveAllDevices(esito.devices);
    } catch (err) {
      return errore(
        `L'importazione non è riuscita: ${messaggio(err)} Ho ricalcolato l'anteprima: se le modifiche risultano ancora da fare, conferma di nuovo.`,
        500
      );
    }
  }

  // 5. Storico: in blocco. Se fallisce basta ricaricare lo stesso file: gli
  // eventi mancanti risultano ancora da aggiungere, gli altri no.
  let storicoFallito: string | null = null;
  if (esito.eventi.length > 0) {
    try {
      const nota = `Importato da file il ${fmtDataIt(todayIso())}`;
      await appendHistoryEvents(esito.eventi.map((e) => ({ ...e, evento: "noleggio" as const, nota })));
    } catch (err) {
      storicoFallito = messaggio(err);
    }
  }

  registraAttivita(req, {
    azione: "Noleggi importati da file",
    dettaglio: `Ausili scritti: ${esito.cambiati}, noleggi nello storico: ${storicoFallito ? 0 : esito.eventi.length}`,
  });

  // 6. Rilettura: quello che c'è ora nel foglio è quello che volevamo scrivere?
  let verificato = false;
  try {
    // Campi in ordine fisso: le schede nuove nascono con un ordine diverso da quelle rilette.
    const confrontabile = (devices: Device[]) =>
      JSON.stringify(devices.map((d) => Object.entries(d).sort(([x], [y]) => (x < y ? -1 : 1))));
    verificato = confrontabile(await listDevices()) === confrontabile(esito.devices);
  } catch {
    // La scrittura è già riuscita: resta solo "non verificato".
  }

  return NextResponse.json({
    piano: pubblico(ora.piano),
    aggiornati: esito.cambiati,
    eventi: storicoFallito ? 0 : esito.eventi.length,
    storicoFallito,
    verificato,
  });
}
