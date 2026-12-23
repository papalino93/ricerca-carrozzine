import { NextRequest, NextResponse } from "next/server";
import { requireBasicAuth } from "@/lib/basic-auth";
import { registraAttivita } from "@/lib/attivita";
import { renderToBuffer } from "@react-pdf/renderer";
import { getSettings, type CompanySettings } from "@/lib/settings";
import { VerbaleDocument, type DatiContratto, type DocumentoTipo, type TariffaDocumento } from "@/lib/pdf/VerbaleDocument";
import { appendDocumentLog } from "@/lib/documentLog";
import { isDriveConfigured, uploadSignedDocument } from "@/lib/drive";
import { todayIso } from "@/lib/dates";
import { findClientIndex, indirizzoCompleto } from "@/lib/client-names";
import { listClients, type ClientRecord } from "@/lib/clients";
import { nomeFileDocumento } from "@/lib/noleggi-ui";

export const runtime = "nodejs";

interface DocumentoRequestBody {
  tipo: DocumentoTipo;
  numeroContratto?: string;
  data?: string;
  note?: string;
  dispositivo: {
    codice: string;
    categoria: string;
    marca: string;
    modello: string;
    larghezza: number | null;
  };
  cliente: {
    nome: string;
    telefono: string;
    /** null = il pannello non l'ha ancora letto: si cerca in anagrafica. */
    indirizzo?: string | null;
  };
  tariffa?: TariffaDocumento | null;
  /** PNG data URI dal riquadro di firma (vedi SignaturePad): assenti sul
   * verbale "di carta" di sempre, presenti solo quando si è firmato sullo
   * schermo — vedi anche isDriveConfigured più sotto. */
  firmaCliente?: string | null;
  firmaOperatore?: string | null;
  firmaClausole?: string | null;
  contratto?: DatiContratto | null;
}

// Una firma tracciata a schermo pesa poche decine di KB: oltre questi limiti
// non è un verbale vero, e generarne il PDF occuperebbe il server a vuoto.
const MAX_FIRMA = 1_500_000;
const MAX_TESTO = 5_000;

function troppoLungo(body: DocumentoRequestBody): boolean {
  const lunghezza = (v: unknown) => (typeof v === "string" ? v.length : 0);
  return (
    lunghezza(body.firmaCliente) > MAX_FIRMA ||
    lunghezza(body.firmaOperatore) > MAX_FIRMA ||
    lunghezza(body.firmaClausole) > MAX_FIRMA ||
    [...Object.values(body.contratto ?? {}), body.note, body.data, body.numeroContratto, body.cliente?.nome, body.cliente?.telefono, body.cliente?.indirizzo].some(
      (v) => lunghezza(v) > MAX_TESTO
    )
  );
}

/** La scheda del cliente, per l'indirizzo e la privacy. Se l'anagrafica non
 * risponde il documento esce lo stesso, con le righe da completare a penna. */
async function schedaCliente(body: DocumentoRequestBody): Promise<ClientRecord | null> {
  if (!body.cliente?.nome) return null;
  const clienti = await listClients().catch(() => []);
  return clienti[findClientIndex(clienti, body.cliente.nome)] ?? null;
}

/** Nascita e codice fiscale scritti nel pannello ma non ancora in scheda: sul
 * foglio privacy non devono mancare se sul contratto ci sono. */
function datiScritti({ contratto }: DocumentoRequestBody): Partial<ClientRecord> {
  return Object.fromEntries(
    (["luogoNascita", "dataNascita", "codiceFiscale"] as const).flatMap((k) => (contratto?.[k] ? [[k, contratto[k]]] : []))
  );
}

function buildDocument(body: DocumentoRequestBody, settings: CompanySettings, scheda: ClientRecord | null) {
  const indirizzo = body.cliente?.indirizzo ?? (scheda ? indirizzoCompleto(scheda) : "");
  // Un contratto firmato sullo schermo va archiviato così com'è: il foglio
  // privacy, che si firma a penna, in quel caso si stampa a parte.
  const suSchermo = Boolean(body.firmaCliente || body.firmaOperatore || body.firmaClausole);
  const foglio = scheda && !scheda.privacyFirmata && !suSchermo ? { ...scheda, ...datiScritti(body) } : null;
  return (
    <VerbaleDocument
      tipo={body.tipo}
      numeroContratto={body.numeroContratto ?? ""}
      data={body.data ?? ""}
      settings={settings}
      dispositivo={body.dispositivo}
      cliente={{ nome: body.cliente?.nome ?? "", telefono: body.cliente?.telefono ?? "", indirizzo }}
      note={body.note ?? ""}
      tariffa={body.tariffa ?? null}
      firmaClienteUrl={body.firmaCliente ?? null}
      firmaOperatoreUrl={body.firmaOperatore ?? null}
      firmaClausoleUrl={body.firmaClausole ?? null}
      contratto={body.contratto ?? null}
      privacy={{ firmata: scheda?.privacyFirmata ?? null, foglio }}
    />
  );
}

// Generabile sia dalla pagina di ricerca sia dall'admin (entrambe richiedono
// login, vedi proxy.ts).
export async function POST(req: NextRequest) {
  // Difesa in profondità: oltre al proxy, un controllo proprio — questa
  // rotta genera documenti con carta intestata, P.IVA e condizioni
  // dell'azienda, e scrive nel registro Documenti.
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = (await req.json()) as DocumentoRequestBody;

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Richiesta non valida" }, { status: 400 });
    }
    if (body.tipo !== "consegna" && body.tipo !== "restituzione") {
      return NextResponse.json({ error: "Tipo documento non valido" }, { status: 400 });
    }
    if (!body.dispositivo?.codice) {
      return NextResponse.json({ error: "Dispositivo non valido" }, { status: 400 });
    }

    if (troppoLungo(body)) {
      return NextResponse.json({ error: "Testo o firma troppo grandi: accorcia le note o rifai la firma." }, { status: 413 });
    }

    const [settings, scheda] = await Promise.all([getSettings(), schedaCliente(body)]);

    const buffer = await renderToBuffer(buildDocument(body, settings, scheda));
    const filename = nomeFileDocumento(body.tipo, body.numeroContratto, body.dispositivo.codice);

    // Firmato E Drive configurato: lo carichiamo anche lì, così resta
    // ritrovabile (link nel registro Documenti) invece di esistere solo
    // come scaricato una volta sul dispositivo di chi l'ha generato. Un
    // documento non firmato (il caso di sempre, "di carta") non viene
    // archiviato da nessuna parte — resta generato al volo e basta, come
    // prima di questa funzione.
    let driveUrl: string | null = null;
    if ((body.firmaCliente || body.firmaOperatore) && isDriveConfigured()) {
      try {
        driveUrl = await uploadSignedDocument(filename, buffer);
      } catch (driveErr) {
        // best-effort anche questo: un problema su Drive non deve impedire
        // all'operatore di scaricare comunque il PDF appena generato.
        console.error("Caricamento su Drive non riuscito:", driveErr);
      }
    }

    // Il registro Documenti traccia ogni generazione (con o senza firma):
    // un errore qui non deve impedire il download del documento già pronto.
    try {
      await appendDocumentLog({
        data: body.data || todayIso(),
        tipo: body.tipo,
        codice: body.dispositivo.codice,
        numeroContratto: body.numeroContratto || null,
        cliente: body.cliente?.nome || null,
        telefono: body.cliente?.telefono || null,
        driveUrl,
      });
    } catch (logErr) {
      // best-effort: non deve bloccare il download, ma va comunque tracciato
      // (altrimenti il registro Documenti può smettere di aggiornarsi senza
      // che nessuno se ne accorga).
      console.error("Registrazione documento non riuscita:", logErr);
    }

    registraAttivita(req, {
      azione: body.tipo === "consegna" ? "Contratto di noleggio generato" : "Verbale di restituzione generato",
      oggetto: `Ausilio ${body.dispositivo.codice}`,
      dettaglio: body.numeroContratto ? `Contratto ${body.numeroContratto}` : undefined,
    });

    const bytes = new Uint8Array(buffer);
    const headers: Record<string, string> = {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    };
    // Il body della risposta è il PDF grezzo (per il download diretto): il
    // link Drive, quando c'è, viaggia in un header a parte così il client
    // può comunque confermarlo all'operatore senza dover fare una seconda
    // richiesta solo per saperlo.
    if (driveUrl) headers["X-Drive-Url"] = driveUrl;

    return new NextResponse(new Blob([bytes]), { headers });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
