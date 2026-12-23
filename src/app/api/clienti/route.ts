import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import {
  adjustClientPunti,
  assignFidelity,
  checkMerge,
  checkRename,
  ClientiError,
  createClient,
  deleteClient,
  mergeClients,
  pulisciAnagrafica,
  segnaPrivacy,
  updateClientAnagrafica,
} from "@/lib/clients";
import { findClientIndex, type AnagraficaPatch } from "@/lib/client-names";
import { renameDeviceClienti } from "@/lib/devices";
import { renameCommesseCliente } from "@/lib/commesse";
import { renameHistoryCliente } from "@/lib/history";
import { renameFascicoliCliente } from "@/lib/fascicoli";

export const runtime = "nodejs";

// Oltre questa cifra è quasi certamente un errore di battitura (o un numero
// di telefono finito nel campo sbagliato), non una rettifica vera.
const MAX_RETTIFICA_PUNTI = 100_000;

function errorResponse(err: unknown): NextResponse {
  if (err instanceof ClientiError) {
    return NextResponse.json({ error: err.message, esistente: err.esistente }, { status: err.status });
  }
  // Il dettaglio tecnico (permessi del foglio, credenziali, id) serve a chi
  // legge i log, non a chi sta al banco. Passano solo i messaggi scritti da
  // noi per l'operatore: quota di Google superata e contatore da correggere.
  console.error("Errore su /api/clienti:", err);
  const messaggio = (err as Error)?.message ?? "";
  return NextResponse.json(
    {
      error: /^(Troppe richieste|Il contatore)/.test(messaggio)
        ? messaggio
        : "Google Sheets non ha risposto come previsto. Ricarica la pagina per controllare se la modifica è stata salvata, poi riprova.",
    },
    { status: 500 }
  );
}

async function readBody<T>(req: NextRequest): Promise<Partial<T>> {
  try {
    const body = await req.json();
    if (body && typeof body === "object") return body as Partial<T>;
  } catch {
    // sotto
  }
  throw new ClientiError("Richiesta non valida");
}

function richiedi(nome: unknown): string {
  if (typeof nome !== "string" || !nome.trim()) throw new ClientiError("Nome obbligatorio");
  return nome;
}

/**
 * Sposta noleggi, commesse, storico e fascicolazioni da un nome cliente a un
 * altro. Va fatto PRIMA di cambiare la riga in anagrafica: se una delle
 * quattro scritture non riesce, la scheda ha ancora il nome vecchio e basta
 * ripetere l'operazione (le parti già spostate non vengono toccate due
 * volte). All'inverso, un errore qui lasciava commesse e fascicolazioni
 * legate a un nome che in anagrafica non esisteva più, senza dirlo.
 */
async function spostaCollegamenti(da: string, a: string): Promise<void> {
  const aree = [
    ["noleggi", renameDeviceClienti],
    ["commesse", renameCommesseCliente],
    ["storico", renameHistoryCliente],
    ["fascicolazioni", renameFascicoliCliente],
  ] as const;
  const esiti = await Promise.allSettled(aree.map(([, rinomina]) => rinomina(da, a)));
  const fallite = aree.filter((_, i) => esiti[i].status === "rejected").map(([area]) => area);
  if (fallite.length > 0) {
    esiti.forEach((e) => e.status === "rejected" && console.error("Rinomina cliente non propagata:", e.reason));
    throw new ClientiError(
      `Non sono riuscito ad aggiornare il nome su: ${fallite.join(", ")}. La scheda non è stata cambiata: riprova tra qualche secondo.`,
      503
    );
  }
}

// Crea un nuovo cliente in anagrafica (es. nuova iscrizione fidelity senza
// che sia già passato da un noleggio o una commessa, oppure un cliente
// nuovo aperto dal modulo Fascicoli Plantari — che passa anche i campi
// anagrafici aggiuntivi in un solo giro, vedi createClient).
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await readBody<{ nome: string } & AnagraficaPatch>(req);
    const { client, clients } = await createClient({ ...body, nome: richiedi(body.nome) });
    registraAttivita(req, { azione: "Cliente creato", oggetto: `Cliente ${client.nome}` });
    return NextResponse.json({ client, clients });
  } catch (err) {
    return errorResponse(err);
  }
}

interface PatchBody {
  nome: string;
  azione: "tessera" | "anagrafica" | "unisci" | "privacy";
  /** Giorno della firma ("privacy"), null se non è firmata. */
  firmata: string | null;
  avvisiWhatsapp: boolean;
  delta: number;
  patch: AnagraficaPatch;
  /** Nuovo nome, se l'operatore corregge un refuso: rinomina la riga
   * anagrafica E propaga il cambiamento a noleggi/commesse/storico/fascicoli
   * che ancora referenziano il nome vecchio. */
  nuovoNome: string;
  /** Scheda che resta quando se ne uniscono due ("unisci"). */
  destinazione: string;
}

// Modifiche a un cliente già in anagrafica. Senza "azione" è la rettifica
// manuale dei punti fedeltà (es. una vendita non passata da Commesse, o una
// correzione): {nome, delta}. L'accredito automatico da una commessa ritirata
// resta in commesse.ts, questo serve solo per i casi che il flusso automatico
// non copre.
export async function PATCH(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await readBody<PatchBody>(req);
    const nome = richiedi(body.nome);

    switch (body.azione) {
      // Rilascio della tessera a un cliente già in anagrafica (arrivato da un
      // noleggio o dai punti di una commessa): createClient lo rifiuterebbe
      // come duplicato, quindi senza questo non avrebbe altro modo di averne
      // una.
      case "tessera": {
        const { client, clients } = await assignFidelity(nome);
        registraAttivita(req, { azione: "Tessera fedeltà assegnata", oggetto: `Cliente ${client.nome}` });
        return NextResponse.json({ client, clients });
      }

      // Correzione/completamento dell'anagrafica di un cliente esistente
      // (es. si scopre il codice fiscale mentre si compila un fascicolo
      // plantare): usata dal modulo Fascicoli Plantari e dalla scheda.
      case "anagrafica": {
        const patch = pulisciAnagrafica(body.patch);
        let nuovoNome: string | undefined;
        if (typeof body.nuovoNome === "string" && body.nuovoNome.trim() && body.nuovoNome.trim() !== nome) {
          nuovoNome = await checkRename(nome, body.nuovoNome);
          await spostaCollegamenti(nome, nuovoNome);
        }
        const client = await updateClientAnagrafica(nome, patch, nuovoNome);
        registraAttivita(req, {
          azione: "Cliente modificato",
          oggetto: `Cliente ${nuovoNome ?? nome}`,
          dettaglio: nuovoNome ? "Nome corretto" : undefined,
          accorpa: true,
        });
        return NextResponse.json({ client });
      }

      case "privacy": {
        const client = await segnaPrivacy(nome, body.firmata ?? null, body.avvisiWhatsapp);
        registraAttivita(req, {
          azione: client.privacyFirmata ? "Privacy segnata come firmata" : "Privacy segnata come non firmata",
          oggetto: `Cliente ${client.nome}`,
        });
        return NextResponse.json({ client });
      }

      // Due schede per la stessa persona (tipico: "Mario Rossi" scritto a un
      // noleggio e "ROSSI Mario" già in anagrafica): tutto passa sulla
      // destinazione e la scheda doppia sparisce.
      case "unisci": {
        const destinazione = await checkMerge(nome, richiedi(body.destinazione));
        await spostaCollegamenti(nome, destinazione);
        const client = await mergeClients(nome, destinazione);
        registraAttivita(req, {
          azione: "Schede cliente unite",
          oggetto: `Cliente ${destinazione}`,
          dettaglio: `Prima anche: ${nome}`,
        });
        return NextResponse.json({ client });
      }
    }

    const delta = body.delta;
    if (typeof delta !== "number" || !Number.isFinite(delta) || Math.trunc(delta) === 0) {
      throw new ClientiError("Indica quanti punti aggiungere o togliere");
    }
    if (Math.abs(delta) > MAX_RETTIFICA_PUNTI) {
      throw new ClientiError(`Massimo ${MAX_RETTIFICA_PUNTI.toLocaleString("it-IT")} punti per volta`);
    }
    const clients = await adjustClientPunti(nome, Math.trunc(delta), { creaSeManca: false });
    registraAttivita(req, {
      azione: "Punti fedeltà corretti",
      oggetto: `Cliente ${nome}`,
      dettaglio: `${delta > 0 ? "+" : ""}${Math.trunc(delta)} punti`,
    });
    return NextResponse.json({ client: clients[findClientIndex(clients, nome)], clients });
  } catch (err) {
    return errorResponse(err);
  }
}

// Riservata all'amministrazione: elimina una riga dall'anagrafica clienti
// (es. un cliente creato per errore). L'anagrafica si popola da sola a ogni
// noleggio (vedi upsertClient in clients.ts): qui serve solo la correzione.
export async function DELETE(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const nome = richiedi(req.nextUrl.searchParams.get("nome"));
    await deleteClient(nome);
    registraAttivita(req, { azione: "Cliente eliminato", oggetto: `Cliente ${nome}` });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
