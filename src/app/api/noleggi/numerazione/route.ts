import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { azzeraNumerazione, leggiNumerazione, NumerazioneError } from "@/lib/numerazione";

export const runtime = "nodejs";
// L'azzeramento fa prima una copia di tutto il gestionale, come /api/backup.
export const maxDuration = 60;
// Si decide se un numero è libero: servono i dati di adesso, non la cache.
export const fetchCache = "force-no-store";

function errore(err: unknown): NextResponse {
  if (err instanceof NumerazioneError) return NextResponse.json({ error: err.message }, { status: 409 });
  console.error("Errore sulla numerazione dei contratti:", (err as Error)?.message);
  return NextResponse.json(
    { error: "Google Sheets non ha risposto come previsto. Ricarica la pagina per vedere la situazione, poi riprova." },
    { status: 500 }
  );
}

export async function GET(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;
  try {
    return NextResponse.json(await leggiNumerazione());
  } catch (err) {
    return errore(err);
  }
}

/** Fa ripartire la numerazione; `usati` è l'elenco che l'operatore ha visto. */
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;
  const body = await req.json().catch(() => null);
  const usati: unknown = body?.usati;
  if (!Array.isArray(usati) || !usati.every((n) => Number.isInteger(n))) {
    return NextResponse.json({ error: "Richiesta non valida" }, { status: 400 });
  }
  try {
    const stato = await azzeraNumerazione(usati);
    registraAttivita(req, { azione: "Numerazione contratti azzerata", dettaglio: `Riparte dal n. ${stato.prossimo}` });
    return NextResponse.json(stato);
  } catch (err) {
    return errore(err);
  }
}
