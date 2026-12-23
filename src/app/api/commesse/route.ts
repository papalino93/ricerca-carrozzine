import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { createCommessa, deleteCommessa, listCommesse, updateCommessa } from "@/lib/commesse";
import { COMMESSA_STATUS_LABEL } from "@/lib/commesse-types";
import { ErroreCommessa, leggiNuova, leggiPatch } from "@/lib/commesse-validazione";

export const runtime = "nodejs";

/** Un dato sbagliato (400) o una scheda che non c'è più (404) non sono
 * guasti del server: solo il resto è un 500. */
function rispostaErrore(err: unknown): NextResponse {
  const status = err instanceof ErroreCommessa ? err.status : 500;
  return NextResponse.json({ error: (err as Error).message }, { status });
}

async function leggiCorpo(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ErroreCommessa("Richiesta non valida");
  }
}

// Riservata all'amministrazione, sempre: a differenza dei dispositivi, le
// commesse non hanno una vista pubblica (niente ricerca clienti su questo).
export async function GET(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const commesse = await listCommesse();
    return NextResponse.json({ commesse }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Crea una nuova commessa: il numero è assegnato qui (progressivo), non
// dal chiamante.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const creata = await createCommessa(leggiNuova(await leggiCorpo(req)));
    registraAttivita(req, { azione: "Commessa creata", oggetto: `Commessa ${creata.commessa.numero}` });
    return NextResponse.json(creata);
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Aggiorna una commessa esistente (stato, esito, dati): il body deve
// contenere "numero" più i soli campi da cambiare. Le date di avviso e
// ritiro le segna il server al cambio di stato, vedi updateCommessa.
export async function PATCH(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await leggiCorpo(req);
    const patch = leggiPatch(body);
    const { numero } = body as { numero?: unknown };
    if (typeof numero !== "string" || !numero) throw new ErroreCommessa("Numero obbligatorio");
    const commesse = await updateCommessa(numero, patch);
    registraAttivita(req, {
      azione: "Commessa modificata",
      oggetto: `Commessa ${numero}`,
      dettaglio: patch.stato ? `Stato: ${COMMESSA_STATUS_LABEL[patch.stato] ?? patch.stato}` : undefined,
      accorpa: true,
    });
    return NextResponse.json({ commesse });
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function DELETE(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const numero = req.nextUrl.searchParams.get("numero");
    if (!numero) throw new ErroreCommessa("Numero obbligatorio");
    const commesse = await deleteCommessa(numero);
    registraAttivita(req, { azione: "Commessa eliminata", oggetto: `Commessa ${numero}` });
    return NextResponse.json({ commesse });
  } catch (err) {
    return rispostaErrore(err);
  }
}
