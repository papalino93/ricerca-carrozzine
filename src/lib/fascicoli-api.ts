import "server-only";
import { NextResponse } from "next/server";
import { EMPTY_CLIENT_TEMPLATE, listClients, normalizeName, type ClientRecord } from "./clients";
import { FascicoloConflictError, FascicoloNonTrovatoError, getFascicolo, type FascicoloRecord } from "./fascicoli";
import { FascicoloValidationError } from "./fascicoli-validazione";
import { getSettings, type CompanySettings } from "./settings";

/** Codice HTTP giusto per ogni errore: l'editor riprova da solo i problemi
 * passeggeri (5xx: Google che non risponde), mai un dato rifiutato (4xx). */
function statoErrore(err: unknown): number {
  if (err instanceof FascicoloConflictError) return 409;
  if (err instanceof FascicoloNonTrovatoError) return 404;
  if (err instanceof FascicoloValidationError || err instanceof SyntaxError) return 400;
  return 503;
}

export function erroreJson(err: unknown): NextResponse {
  return NextResponse.json({ error: (err as Error).message }, { status: statoErrore(err) });
}

/** Le stampe si aprono in una scheda del browser: un errore lì deve essere
 * una pagina leggibile, non una riga di JSON. */
export function errorePagina(err: unknown): NextResponse {
  const messaggio = (err as Error).message.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return new NextResponse(
    `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Stampa non riuscita</title></head>
<body style="font-family:system-ui,sans-serif;background:#f6f5ee;color:#17301b;padding:40px 20px;max-width:560px;margin:auto">
<h1 style="font-size:20px">Stampa non riuscita</h1><p>${messaggio}</p>
<p>Chiudi questa scheda, torna alla fascicolazione e riprova. I dati compilati non sono andati persi.</p></body></html>`,
    { status: statoErrore(err), headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  );
}

export function rispostaPdf(pdf: Buffer, filename: string): NextResponse {
  return new NextResponse(new Blob([new Uint8Array(pdf)]), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

export interface DatiStampa {
  settings: CompanySettings;
  cliente: ClientRecord;
  fascicolo: FascicoloRecord;
}

/** Tutto ciò che serve a una stampa. I dati del cliente arrivano sempre
 * dall'anagrafica, mai ridigitati sulla fascicolazione. */
export async function leggiDatiStampa(numero: string): Promise<DatiStampa> {
  const [fascicolo, settings, clients] = await Promise.all([getFascicolo(numero), getSettings(), listClients()]);
  if (!fascicolo) throw new FascicoloNonTrovatoError(numero);
  const cliente =
    clients.find((c) => normalizeName(c.nome) === normalizeName(fascicolo.clienteNome)) ??
    EMPTY_CLIENT_TEMPLATE(fascicolo.clienteNome, fascicolo.clienteCF);
  return { settings, cliente, fascicolo };
}
