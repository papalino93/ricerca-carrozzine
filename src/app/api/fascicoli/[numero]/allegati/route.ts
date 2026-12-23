import { NextRequest, NextResponse } from "next/server";
import { requireBasicAuth } from "@/lib/basic-auth";
import { registraAttivita } from "@/lib/attivita";
import {
  addFascicoloAllegatoImmagine,
  addFascicoloAllegatoPdf,
  assertFascicoloAllegatoRoom,
  documentoInDataUri,
  listFascicoloAllegati,
  removeFascicoloAllegato,
} from "@/lib/fascicoli-allegati";
import { getFascicolo } from "@/lib/fascicoli";
import { erroreJson } from "@/lib/fascicoli-api";
import { isFascicoliDriveConfigured, uploadFascicoloAllegato } from "@/lib/drive";

export const runtime = "nodejs";

// Allegati del fascicolo (prescrizione medica, autorizzazione ASL, altra
// documentazione): immagini dentro il foglio come la galleria foto dei
// dispositivi, PDF caricati su Drive (troppo pesanti per una cella).
export async function GET(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    const allegati = await listFascicoloAllegati(numero);
    return NextResponse.json({ allegati });
  } catch (err) {
    return erroreJson(err);
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    if (!(await getFascicolo(numero))) {
      return NextResponse.json({ error: `Fascicolazione ${numero} non trovata` }, { status: 404 });
    }

    const form = await req.formData();
    const file = form.get("file");
    const etichetta = form.get("etichetta");
    const etichettaStr = typeof etichetta === "string" ? etichetta : "";

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Nessun file ricevuto" }, { status: 400 });
    }

    // Controllato PRIMA di comprimere l'immagine o caricare il PDF su
    // Drive: farlo dopo (come faceva addFascicoloAllegatoPdf/Immagine da
    // sole) sprecava il lavoro e, per i PDF, lasciava un file orfano su
    // Drive ogni volta che si riprovava oltre il limite.
    await assertFascicoloAllegatoRoom(numero);

    if (file.type.startsWith("image/")) {
      const dataUri = await documentoInDataUri(Buffer.from(await file.arrayBuffer()));
      const allegati = await addFascicoloAllegatoImmagine({
        numero,
        etichetta: etichettaStr,
        nome: file.name,
        immagine: dataUri,
      });
      registraAttivita(req, { azione: "Allegato aggiunto", oggetto: `Fascicolazione ${numero}` });
      return NextResponse.json({ allegati });
    }

    if (file.type === "application/pdf") {
      if (!isFascicoliDriveConfigured()) {
        return NextResponse.json(
          {
            error:
              "I PDF si possono caricare solo con Google Drive attivo, e qui non lo è ancora. Fotografa o scansiona il documento come immagine: va benissimo lo stesso.",
          },
          { status: 400 }
        );
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      if (!buffer.subarray(0, 1024).includes("%PDF-")) {
        return NextResponse.json({ error: "Questo file non è un vero PDF: riesportalo e riprova." }, { status: 400 });
      }
      const filename = `allegato-${numero}-${Date.now()}-${file.name.replace(/[^\p{L}\p{N} ._()-]/gu, "_").slice(-100)}`;
      const { id: driveFileId, url: driveUrl } = await uploadFascicoloAllegato(filename, buffer);
      const allegati = await addFascicoloAllegatoPdf({
        numero,
        etichetta: etichettaStr,
        nome: file.name,
        driveUrl,
        driveFileId,
      });
      registraAttivita(req, { azione: "Allegato aggiunto", oggetto: `Fascicolazione ${numero}` });
      return NextResponse.json({ allegati });
    }

    return NextResponse.json({ error: "Formato non supportato: solo immagini o PDF" }, { status: 400 });
  } catch (err) {
    return erroreJson(err);
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Id allegato obbligatorio" }, { status: 400 });
    }
    const allegati = await removeFascicoloAllegato(numero, id);
    registraAttivita(req, { azione: "Allegato eliminato", oggetto: `Fascicolazione ${numero}` });
    return NextResponse.json({ allegati });
  } catch (err) {
    return erroreJson(err);
  }
}
