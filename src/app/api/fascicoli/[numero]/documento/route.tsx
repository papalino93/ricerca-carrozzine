import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { renderToBuffer } from "@react-pdf/renderer";
import { requireBasicAuth } from "@/lib/basic-auth";
import { downloadDriveFile, isFascicoliDriveConfigured, uploadFascicoloPdf } from "@/lib/drive";
import { updateFascicolo } from "@/lib/fascicoli";
import { getFascicoloAllegatiImmagini, immaginePerPdf, listFascicoloAllegati } from "@/lib/fascicoli-allegati";
import { erroreJson, errorePagina, leggiDatiStampa, rispostaPdf, type DatiStampa } from "@/lib/fascicoli-api";
import { appendFascicoloPdfLog, type FascicoloPdfLogEntry } from "@/lib/fascicoli-pdf-log";
import { FascicoloDocument } from "@/lib/pdf/FascicoloDocument";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Unisce ai byte del PDF già renderizzato le pagine dei PDF allegati
 * (prescrizioni/autorizzazioni caricate come PDF, non come immagine). Se uno
 * non si riesce a leggere non si blocca la stampa, ma al suo posto resta una
 * pagina che lo dice: un allegato sparito in silenzio da una copia d'archivio
 * non lo scoprirebbe nessuno.
 */
async function mergeAllegatiPdf(baseBuffer: Buffer, allegatiPdf: { driveFileId: string; nome: string }[]): Promise<Buffer> {
  if (allegatiPdf.length === 0) return baseBuffer;
  const merged = await PDFDocument.load(baseBuffer);
  for (const a of allegatiPdf) {
    try {
      const toMerge = await PDFDocument.load(await downloadDriveFile(a.driveFileId));
      const pages = await merged.copyPages(toMerge, toMerge.getPageIndices());
      for (const page of pages) merged.addPage(page);
    } catch (err) {
      console.error(`Allegato PDF ${a.driveFileId} non incluso nella stampa interna:`, err);
      const font = await merged.embedFont(StandardFonts.Helvetica);
      const page = merged.addPage([595.28, 841.89]);
      // I font standard dei PDF coprono solo l'alfabeto occidentale: un nome
      // con altri caratteri farebbe fallire proprio la pagina di avviso.
      const nome = a.nome.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "?").slice(0, 70);
      page.drawText(`Allegato non incluso: ${nome}`, { x: 44, y: 760, size: 12, font });
      page.drawText("Il file PDF non è leggibile o non è più su Google Drive: va stampato a parte.", { x: 44, y: 740, size: 10, font });
    }
  }
  return Buffer.from(await merged.save());
}

async function generaPdf(dati: DatiStampa): Promise<Buffer> {
  const { numero } = dati.fascicolo;
  // Solo la stampa interna completa porta con sé gli allegati: le immagini
  // diventano pagine extra dello stesso PDF, i PDF si uniscono dopo.
  const allegati = await listFascicoloAllegati(numero);
  const immagini = allegati.filter((a) => a.formato === "immagine");
  const perId = await getFascicoloAllegatiImmagini(numero, immagini.map((a) => a.id));
  const allegatiImmagini = await Promise.all(
    immagini.map(async (a) => ({
      dataUri: await immaginePerPdf(perId.get(a.id)),
      etichetta: a.etichetta || a.nome,
    }))
  );
  const pdf = await renderToBuffer(<FascicoloDocument {...dati} allegatiImmagini={allegatiImmagini} />);
  return mergeAllegatiPdf(
    pdf,
    allegati.flatMap((a) =>
      a.formato === "pdf" && a.driveFileId ? [{ driveFileId: a.driveFileId, nome: a.etichetta || a.nome }] : []
    )
  );
}

// Stampa interna completa: solo lettura, si può aprire e ricaricare quante
// volte si vuole.
export async function GET(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    const dati = await leggiDatiStampa(numero);
    return rispostaPdf(await generaPdf(dati), `fascicolazione-${numero}-rev${dati.fascicolo.versione}.pdf`);
  } catch (err) {
    return errorePagina(err);
  }
}

// Registra la stampa interna: nuova versione, copia su Drive (se
// configurato) e riga nel registro delle stampe. È una POST separata, non più
// un parametro della GET: ricaricare la scheda del PDF, o il browser che la
// riapre da solo, avrebbe creato ogni volta una versione e un file in più.
export async function POST(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    const dati = await leggiDatiStampa(numero);
    // Il PDF si prepara prima di toccare la versione: se la generazione
    // fallisce non resta registrata una stampa mai esistita.
    const drive = isFascicoliDriveConfigured();
    const versione = dati.fascicolo.versione + 1;
    const pdf = drive ? await generaPdf({ ...dati, fascicolo: { ...dati.fascicolo, versione } }) : null;

    const fascicolo = await updateFascicolo(numero, {
      incrementaVersione: true,
      ifUltimaModifica: dati.fascicolo.ultimaModifica,
    });
    registraAttivita(req, { azione: "PDF fascicolazione generato", oggetto: `Fascicolazione ${numero}` });

    let driveUrl: string | null = null;
    if (pdf) {
      try {
        driveUrl = await uploadFascicoloPdf(`fascicolazione-${numero}-v${versione}.pdf`, pdf);
      } catch (err) {
        // best-effort, stesso pattern di /api/documento: un problema su Drive
        // non deve impedire la stampa. L'editor però lo dice all'operatore.
        console.error("Archiviazione su Drive non riuscita:", err);
      }
    }

    const stampa: FascicoloPdfLogEntry = {
      data: new Date().toISOString(),
      fascicoloNumero: numero,
      versione,
      operatore: fascicolo.operatore,
      driveUrl,
    };
    try {
      await appendFascicoloPdfLog(stampa);
    } catch (err) {
      console.error("Registrazione PDF fascicolo non riuscita:", err);
    }

    const archiviazione = !drive ? "non_configurata" : driveUrl ? "riuscita" : "non_riuscita";
    return NextResponse.json({ fascicolo, stampa, archiviazione });
  } catch (err) {
    return erroreJson(err);
  }
}
