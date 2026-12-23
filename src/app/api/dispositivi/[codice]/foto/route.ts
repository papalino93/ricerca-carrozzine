import { NextRequest } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { DeviceError, deviceExists, setDevicePhoto } from "@/lib/devices";
import { imageToDataUri, verificaFoto } from "@/lib/image-to-data-uri";
import { leggiFotoCaricata, rispostaDispositivi, rispostaErrore } from "../../_risposte";

export const runtime = "nodejs";

// Riservata all'amministrazione: salva la foto come data URI nella riga del dispositivo.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ codice: string }> }
) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { codice } = await params;
    if (!(await deviceExists(codice))) throw new DeviceError(`Dispositivo ${codice} non trovato`, 404);
    const originale = await leggiFotoCaricata(await req.formData());
    let dataUri: string;
    try {
      await verificaFoto(originale);
      dataUri = await imageToDataUri(originale);
    } catch (err) {
      throw new DeviceError((err as Error).message);
    }
    const devices = await setDevicePhoto(codice, dataUri);
    registraAttivita(req, { azione: "Foto principale cambiata", oggetto: `Ausilio ${codice}` });
    // Fra gli aggiornamenti "leggeri" questa è l'unica immagine che serve.
    return rispostaDispositivi(req, devices, codice);
  } catch (err) {
    return rispostaErrore(err);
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
    const devices = await setDevicePhoto(codice, null);
    registraAttivita(req, { azione: "Foto principale tolta", oggetto: `Ausilio ${codice}` });
    return rispostaDispositivi(req, devices);
  } catch (err) {
    return rispostaErrore(err);
  }
}
