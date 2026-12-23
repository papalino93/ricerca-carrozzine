import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { leggiCorpo, rispostaErrore } from "@/lib/impostazioni-validazione";
import { aggiornaSettings, getSettings } from "@/lib/settings";

export const runtime = "nodejs";

// Protetta dal proxy E da un controllo proprio in ogni gestore (difesa in
// profondità): il matcher del proxy è una singola regex scritta a mano,
// modificarla per sbaglio non deve poter esporre queste rotte.
export async function GET(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const settings = await getSettings();
    return NextResponse.json({ settings });
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Accetta anche solo alcune impostazioni: le altre restano invariate.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const settings = await aggiornaSettings(await leggiCorpo(req));
    registraAttivita(req, { azione: "Impostazioni modificate" });
    return NextResponse.json({ ok: true, settings });
  } catch (err) {
    return rispostaErrore(err);
  }
}
