import { NextRequest, NextResponse } from "next/server";
import { requireBasicAuth } from "@/lib/basic-auth";
import { registraAttivita } from "@/lib/attivita";
import { addDevicePhoto, listDevicePhotos, removeDevicePhoto } from "@/lib/photos";
import { DeviceError, deviceExists } from "@/lib/devices";
import { imageToDataUri, verificaFoto } from "@/lib/image-to-data-uri";
import { leggiFotoCaricata, rispostaErrore } from "../../_risposte";

export const runtime = "nodejs";

// Riservata all'amministrazione: galleria di foto aggiuntive per dispositivo
// (oltre alla foto principale gestita da /foto), lista aperta e non a slot fissi.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ codice: string }> }
) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { codice } = await params;
    const photos = await listDevicePhotos(codice);
    return NextResponse.json({ photos });
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ codice: string }> }
) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { codice } = await params;
    const form = await req.formData();
    const tipo = form.get("tipo");
    if (!(await deviceExists(codice))) throw new DeviceError(`Dispositivo ${codice} non trovato`, 404);
    const originale = await leggiFotoCaricata(form);
    let dataUri: string;
    try {
      await verificaFoto(originale);
      dataUri = await imageToDataUri(originale);
    } catch (err) {
      throw new DeviceError((err as Error).message);
    }
    const photos = await addDevicePhoto({
      codice,
      tipo: typeof tipo === "string" ? tipo : "",
      immagine: dataUri,
    });
    registraAttivita(req, { azione: "Foto aggiunta", oggetto: `Ausilio ${codice}` });
    return NextResponse.json({ photos });
  } catch (err) {
    return rispostaErrore(err, 400);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ codice: string }> }
) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { codice } = await params;
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Id foto obbligatorio" }, { status: 400 });
    }
    const photos = await removeDevicePhoto(codice, id);
    registraAttivita(req, { azione: "Foto eliminata", oggetto: `Ausilio ${codice}` });
    return NextResponse.json({ photos });
  } catch (err) {
    return rispostaErrore(err, 400);
  }
}
