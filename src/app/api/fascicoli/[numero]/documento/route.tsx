import { NextRequest, NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { requireBasicAuth } from "@/lib/basic-auth";
import { registraAttivita } from "@/lib/attivita";
import { renderToBuffer } from "@react-pdf/renderer";
import { getSettings } from "@/lib/settings";
import { getFascicolo, updateFascicolo } from "@/lib/fascicoli";
import { listClients, normalizeName, EMPTY_CLIENT_TEMPLATE } from "@/lib/clients";
import { FascicoloDocument } from "@/lib/pdf/FascicoloDocument";
import { isFascicoliDriveConfigured, uploadFascicoloPdf, downloadDriveFile } from "@/lib/drive";
import { appendFascicoloPdfLog } from "@/lib/fascicoli-pdf-log";
import { getFascicoloAllegatiImmagini, listFascicoloAllegati } from "@/lib/fascicoli-allegati";

/**
 * Unisce ai byte del PDF già renderizzato le pagine dei PDF allegati
 * (prescrizioni/autorizzazioni caricate come PDF, non come immagine): solo
 * nella stampa interna completa. Best-effort per allegato — se uno non si
 * riesce a scaricare da Drive, si salta e si prosegue con gli altri invece
 * di far fallire l'intera generazione del fascicolo.
 */
async function mergeAllegatiPdf(baseBuffer: Buffer, allegatiPdf: { driveFileId: string; etichetta: string }[]): Promise<Buffer> {
  if (allegatiPdf.length === 0) return baseBuffer;
  const merged = await PDFDocument.load(baseBuffer);
  for (const a of allegatiPdf) {
    try {
      const bytes = await downloadDriveFile(a.driveFileId);
      const toMerge = await PDFDocument.load(bytes);
      const pages = await merged.copyPages(toMerge, toMerge.getPageIndices());
      for (const page of pages) merged.addPage(page);
    } catch (err) {
      console.error(`Allegato PDF "${a.etichetta}" non incluso nella stampa interna:`, err);
    }
  }
  return Buffer.from(await merged.save());
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Genera il PDF del fascicolo: recupera i dati del cliente dall'anagrafica
// (mai ridigitati), li unisce al contenuto del fascicolo e produce un unico
// documento pronto per la stampa.
//
// Due modalità, dalla query string:
// - "Anteprima" (default): render al volo, non tocca versione né archivio —
//   libero da guardare quante volte si vuole mentre si compila.
// - ?finalizza=1 ("Scarica PDF"/"Stampa"): è la generazione che conta —
//   incrementa la versione del fascicolo, e se Drive è configurato archivia
//   il PDF e lo registra nel log. Se Drive non è configurato, il PDF resta
//   comunque scaricabile: non si finge un'archiviazione che non è avvenuta.
export async function GET(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    const finalizza = req.nextUrl.searchParams.get("finalizza") === "1";
    const inline = req.nextUrl.searchParams.get("inline") === "1";

    let fascicolo = await getFascicolo(numero);
    if (!fascicolo) {
      return NextResponse.json({ error: `Fascicolazione ${numero} non trovata` }, { status: 404 });
    }
    if (finalizza) {
      fascicolo = await updateFascicolo(numero, { incrementaVersione: true });
      registraAttivita(req, { azione: "PDF fascicolazione generato", oggetto: `Fascicolazione ${numero}` });
    }

    const [settings, clients, allegati] = await Promise.all([
      getSettings(),
      listClients(),
      listFascicoloAllegati(numero).catch(() => []),
    ]);
    const cliente =
      clients.find((c) => normalizeName(c.nome) === normalizeName(fascicolo.clienteNome)) ??
      EMPTY_CLIENT_TEMPLATE(fascicolo.clienteNome, fascicolo.clienteCF);

    // Solo la stampa interna completa porta con sé gli allegati: le
    // immagini diventano pagine extra dello stesso PDF renderizzato, i PDF
    // vengono uniti a livello di byte dopo (vedi mergeAllegatiPdf).
    // Una sola scansione dei metadati per tutte le immagini insieme (vedi
    // getFascicoloAllegatiImmagini), non una per immagine: con più
    // allegati era una rilettura completa ripetuta per ognuno.
    const allegatiImmaginiMeta = allegati.filter((a) => a.formato === "immagine");
    const immaginiPerId = await getFascicoloAllegatiImmagini(
      numero,
      allegatiImmaginiMeta.map((a) => a.id)
    );
    const allegatiImmagini = allegatiImmaginiMeta
      .map((a) => ({ dataUri: immaginiPerId.get(a.id), etichetta: a.etichetta }))
      .filter((a): a is { dataUri: string; etichetta: string } => Boolean(a.dataUri));
    const allegatiPdf = allegati
      .filter((a) => a.formato === "pdf" && Boolean(a.driveFileId))
      .map((a) => ({ driveFileId: a.driveFileId as string, etichetta: a.etichetta }));

    let buffer = await renderToBuffer(
      <FascicoloDocument settings={settings} cliente={cliente} fascicolo={fascicolo} allegatiImmagini={allegatiImmagini} />
    );
    buffer = await mergeAllegatiPdf(buffer, allegatiPdf);

    let driveUrl: string | null = null;
    if (finalizza) {
      if (isFascicoliDriveConfigured()) {
        try {
          const filename = `fascicolazione-${fascicolo.numero}-v${fascicolo.versione}.pdf`;
          driveUrl = await uploadFascicoloPdf(filename, buffer);
        } catch (driveErr) {
          // best-effort, stesso pattern di /api/documento: un problema su
          // Drive non deve impedire il download del PDF appena generato.
          console.error("Archiviazione su Drive non riuscita:", driveErr);
        }
      }

      try {
        await appendFascicoloPdfLog({
          data: new Date().toISOString(),
          fascicoloNumero: fascicolo.numero,
          versione: fascicolo.versione,
          operatore: fascicolo.operatore,
          driveUrl,
        });
      } catch (logErr) {
        console.error("Registrazione PDF fascicolo non riuscita:", logErr);
      }
    }

    const bytes = new Uint8Array(buffer);
    const headers: Record<string, string> = {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="fascicolazione-${fascicolo.numero}.pdf"`,
      "Cache-Control": "no-store",
    };
    if (driveUrl) headers["X-Drive-Url"] = driveUrl;

    return new NextResponse(new Blob([bytes]), { headers });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
