import { NextRequest, NextResponse } from "next/server";
import { requireBasicAuth } from "@/lib/basic-auth";
import { registraAttivita } from "@/lib/attivita";
import {
  createCommessa,
  deleteCommessa,
  listCommesse,
  updateCommessa,
  type CommessaRecord,
} from "@/lib/commesse";
import { COMMESSA_STATUS_LABEL } from "@/lib/commesse-types";

export const runtime = "nodejs";

// Riservata all'amministrazione, sempre: a differenza dei dispositivi, le
// commesse non hanno una vista pubblica (niente ricerca clienti su questo).
export async function GET(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const commesse = await listCommesse();
    return NextResponse.json({ commesse });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

// Crea una nuova commessa: il numero è assegnato qui (progressivo), non
// dal chiamante.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = (await req.json()) as Omit<CommessaRecord, "numero" | "stato" | "creata" | "puntiAssegnati">;
    if (!body.cliente?.trim()) {
      return NextResponse.json({ error: "Cliente obbligatorio" }, { status: 400 });
    }
    if (!body.telefono?.trim() && !body.cellulare?.trim()) {
      return NextResponse.json({ error: "Telefono o cellulare obbligatorio" }, { status: 400 });
    }
    const commessa = await createCommessa(body);
    registraAttivita(req, { azione: "Commessa creata", oggetto: `Commessa ${commessa.numero}` });
    const commesse = await listCommesse();
    return NextResponse.json({ commessa, commesse });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

// Aggiorna una commessa esistente (stato, esito, date di consegna/ritiro,
// ecc.): il body deve contenere "numero" più i soli campi da cambiare.
export async function PATCH(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = (await req.json()) as { numero: string } & Partial<CommessaRecord>;
    if (!body.numero) {
      return NextResponse.json({ error: "Numero obbligatorio" }, { status: 400 });
    }
    const { numero, ...patch } = body;
    await updateCommessa(numero, patch);
    registraAttivita(req, {
      azione: "Commessa modificata",
      oggetto: `Commessa ${numero}`,
      dettaglio: patch.stato ? `Stato: ${COMMESSA_STATUS_LABEL[patch.stato] ?? patch.stato}` : undefined,
      accorpa: true,
    });
    const commesse = await listCommesse();
    return NextResponse.json({ commesse });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const numero = req.nextUrl.searchParams.get("numero");
    if (!numero) {
      return NextResponse.json({ error: "Numero obbligatorio" }, { status: 400 });
    }
    const commesse = await deleteCommessa(numero);
    registraAttivita(req, { azione: "Commessa eliminata", oggetto: `Commessa ${numero}` });
    return NextResponse.json({ commesse });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
