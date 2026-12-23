import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { archiveDevice, unarchiveDevice } from "@/lib/devices";
import { leggiCorpo, rispostaDispositivi, rispostaErrore } from "../../_risposte";

export const runtime = "nodejs";

// Riservata all'amministrazione: segna un dispositivo come venduto/rottamato.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ codice: string }> }
) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { codice } = await params;
    const body = await leggiCorpo(req);
    if (body.tipo !== "venduto" && body.tipo !== "rottamato") {
      return NextResponse.json({ error: "Tipo di archiviazione non valido" }, { status: 400 });
    }
    const devices = await archiveDevice(codice, body.tipo);
    registraAttivita(req, { azione: "Ausilio archiviato", oggetto: `Ausilio ${codice}`, dettaglio: body.tipo });
    return rispostaDispositivi(req, devices);
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Riservata all'amministrazione: riporta un dispositivo archiviato in magazzino attivo.
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ codice: string }> }
) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { codice } = await params;
    const devices = await unarchiveDevice(codice);
    registraAttivita(req, { azione: "Ausilio riportato in magazzino", oggetto: `Ausilio ${codice}` });
    return rispostaDispositivi(req, devices);
  } catch (err) {
    return rispostaErrore(err);
  }
}
