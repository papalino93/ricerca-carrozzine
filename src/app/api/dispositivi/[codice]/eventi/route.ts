import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import {
  DeviceError,
  leggiData,
  leggiNumero,
  leggiTesto,
  rentDevice,
  returnDevice,
  sanitizeDevice,
  verifyDevice,
} from "@/lib/devices";
import { listHistory } from "@/lib/history";
import { leggiCorpo, rispostaDispositivi, rispostaErrore } from "../../_risposte";

export const runtime = "nodejs";

const AZIONE_EVENTO: Record<string, string> = {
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
    return rispostaErrore(err);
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
    const body = await leggiCorpo(req);

    let devices;
    switch (body.tipo) {
      case "noleggio": {
        const cliente = leggiTesto(body.cliente, "Cliente", 200);
        if (!cliente) throw new DeviceError("Cliente obbligatorio");
        const dal = leggiData(body.dal, "Inizio noleggio");
        const alPrevisto = leggiData(body.alPrevisto, "Rientro previsto");
        if (dal && alPrevisto && alPrevisto < dal) {
          throw new DeviceError("Il rientro previsto non può essere prima dell'inizio del noleggio.");
        }
        const tariffaApplicata = leggiNumero(body.tariffaApplicata, "Tariffa applicata");
        devices = await rentDevice(codice, {
          cliente,
          telefono: leggiTesto(body.telefono, "Telefono", 100) || null,
          recapito: {
            indirizzo: leggiTesto(body.indirizzo, "Indirizzo", 200) || null,
            cap: leggiTesto(body.cap, "CAP", 10) || null,
            localita: leggiTesto(body.localita, "Città", 100) || null,
          },
          dal,
          alPrevisto,
          tariffaApplicata,
          // Un importo senza unità (o viceversa) non si può calcolare.
          tariffaUnita:
            tariffaApplicata == null ? null : body.tariffaUnita === "settimana" ? "settimana" : "giorno",
          costoConsegna: leggiNumero(body.costoConsegna, "Costo consegna"),
          notaTariffa: leggiTesto(body.notaTariffa, "Nota della tariffa", 2000) || null,
          notaNoleggio: leggiTesto(body.notaNoleggio, "Note del noleggio", 5000) || null,
        });
        break;
      }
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
    return rispostaDispositivi(req, devices);
  } catch (err) {
    return rispostaErrore(err);
  }
}
