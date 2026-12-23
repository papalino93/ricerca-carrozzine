import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { createDevice, deleteDevice, DeviceError, listDevices, updateDevice } from "@/lib/devices";
import { leggiCorpo, rispostaDispositivi, rispostaErrore } from "./_risposte";

export const runtime = "nodejs";

// Accessibile a chiunque sia autenticato (vedi proxy.ts). Nessun campo
// viene più nascosto: l'accesso all'app è uno solo e chi entra vede
// comunque tutto da /admin, mentre oscurare telefono, numero di noleggio e
// prezzi qui rompeva la ricerca per numero di contratto e faceva salvare
// campi vuoti sopra i prezzi reali. "?vista=admin" resta solo per decidere
// se includere gli archiviati, "?foto=no" per non rimandare le immagini.
export async function GET(req: NextRequest) {
  try {
    const devices = await listDevices();
    const full = req.nextUrl.searchParams.get("vista") === "admin";
    // Un dispositivo venduto/rottamato non è più noleggiabile: fuori dalla
    // vista pubblica (come il caricamento iniziale della home, vedi
    // app/page.tsx), visibile solo da admin dietro "Mostra archiviati".
    return rispostaDispositivi(req, full ? devices : devices.filter((d) => !d.archiviato));
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Scrittura: riservata all'amministrazione. Con `nuovo: true` crea la scheda
// (e rifiuta un codice già usato), altrimenti modifica quella esistente: nel
// corpo bastano il codice e i campi cambiati.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await leggiCorpo(req);
    if (typeof body.codice !== "string" || !body.codice.trim()) {
      return NextResponse.json({ error: "Codice obbligatorio" }, { status: 400 });
    }
    const devices = body.nuovo === true ? await createDevice(body) : await updateDevice(body.codice, body);
    registraAttivita(req, {
      azione: body.nuovo === true ? "Ausilio aggiunto" : "Ausilio salvato",
      oggetto: `Ausilio ${body.codice.trim()}`,
      accorpa: true,
    });
    return rispostaDispositivi(req, devices);
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function DELETE(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const codice = req.nextUrl.searchParams.get("codice");
    if (!codice) throw new DeviceError("Codice obbligatorio");
    const devices = await deleteDevice(codice);
    registraAttivita(req, { azione: "Ausilio eliminato", oggetto: `Ausilio ${codice}` });
    return rispostaDispositivi(req, devices);
  } catch (err) {
    return rispostaErrore(err);
  }
}
