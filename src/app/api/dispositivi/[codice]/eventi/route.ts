import { NextRequest, NextResponse } from "next/server";
import { requireBasicAuth } from "@/lib/basic-auth";
import { registraAttivita } from "@/lib/attivita";
import { rentDevice, returnDevice, sanitizeDevice, verifyDevice } from "@/lib/devices";
import { listHistory } from "@/lib/history";
import type { TariffaUnita } from "@/lib/tariffe-types";

export const runtime = "nodejs";

interface EventoBody {
  tipo: "noleggio" | "restituzione" | "sanificazione" | "verifica";
  cliente?: string;
  telefono?: string | null;
  dal?: string | null;
  alPrevisto?: string | null;
  tariffaApplicata?: number | null;
  tariffaUnita?: TariffaUnita | null;
  costoConsegna?: number | null;
  notaTariffa?: string | null;
  notaNoleggio?: string | null;
}

const AZIONE_EVENTO: Record<EventoBody["tipo"], string> = {
  noleggio: "Noleggio registrato",
  restituzione: "Restituzione registrata",
  sanificazione: "Sanificazione registrata",
  verifica: "Verifica registrata",
};

// Riservata all'amministrazione: storico eventi di un dispositivo.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ codice: string }> }
) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { codice } = await params;
    const events = await listHistory(codice);
    return NextResponse.json({ events });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}

// Riservata all'amministrazione: cambia stato del dispositivo e registra l'evento nello Storico.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ codice: string }> }
) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { codice } = await params;
    const body = (await req.json()) as EventoBody;

    let devices;
    switch (body.tipo) {
      case "noleggio":
        if (!body.cliente?.trim()) {
          return NextResponse.json({ error: "Cliente obbligatorio" }, { status: 400 });
        }
        devices = await rentDevice(codice, {
          cliente: body.cliente.trim(),
          telefono: body.telefono?.trim() || null,
          dal: body.dal || null,
          alPrevisto: body.alPrevisto || null,
          tariffaApplicata: body.tariffaApplicata ?? null,
          tariffaUnita: body.tariffaUnita ?? null,
          costoConsegna: body.costoConsegna ?? null,
          notaTariffa: body.notaTariffa ?? null,
          notaNoleggio: body.notaNoleggio?.trim() || null,
        });
        break;
      case "restituzione":
        devices = await returnDevice(codice);
        break;
      case "sanificazione":
        devices = await sanitizeDevice(codice);
        break;
      case "verifica":
        devices = await verifyDevice(codice);
        break;
      default:
        return NextResponse.json({ error: "Tipo evento non valido" }, { status: 400 });
    }

    registraAttivita(req, { azione: AZIONE_EVENTO[body.tipo], oggetto: `Ausilio ${codice}` });
    return NextResponse.json({ devices });
  } catch (err) {
    return NextResponse.json(
      { error: (err as Error).message },
      { status: 500 }
    );
  }
}
