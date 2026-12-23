import { NextRequest, NextResponse } from "next/server";
import { DeviceError, senzaFoto, type Device } from "@/lib/devices";

/**
 * Elenco aggiornato dopo una lettura o una modifica. Con `?foto=no` le
 * immagini non viaggiano (vedi siglaFoto in device-types.ts): chi non lo
 * chiede continua a ricevere l'elenco completo.
 */
export function rispostaDispositivi(req: NextRequest, devices: Device[], conFotoDi?: string): NextResponse {
  const leggera = req.nextUrl.searchParams.get("foto") === "no";
  return NextResponse.json({ devices: leggera ? senzaFoto(devices, conFotoDi) : devices });
}

/** Un dato sbagliato è colpa della richiesta (4xx), un guasto no (500 o
 * lo stato indicato da chi chiama). */
export function rispostaErrore(err: unknown, altrimenti = 500): NextResponse {
  const message = err instanceof Error ? err.message : "Operazione non riuscita";
  return NextResponse.json({ error: message }, { status: err instanceof DeviceError ? err.status : altrimenti });
}

/** Corpo JSON come oggetto semplice, o un errore leggibile. */
export async function leggiCorpo(req: NextRequest): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new DeviceError("Richiesta non valida");
  return body as Record<string, unknown>;
}

/** Oltre questo peso Vercel rifiuta comunque la richiesta (limite 4,5 MB). */
const MAX_FOTO_BYTES = 4.5 * 1024 * 1024;

/** Il file di un modulo di caricamento foto, già controllato nel peso. */
export async function leggiFotoCaricata(form: FormData): Promise<Buffer> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new DeviceError("Nessun file ricevuto");
  if (file.size > MAX_FOTO_BYTES) throw new DeviceError("Foto troppo pesante: massimo 4,5 MB.");
  return Buffer.from(await file.arrayBuffer());
}
