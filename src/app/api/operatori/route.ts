import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { leggiCorpo, nomeEsistente, rispostaErrore } from "@/lib/impostazioni-validazione";
import { addOperatore, listOperatori, removeOperatore } from "@/lib/operatori";

export const runtime = "nodejs";

// Serve al menu "Operatore" di Commesse (richiede comunque login, vedi proxy.ts).
export async function GET() {
  try {
    const operatori = await listOperatori();
    return NextResponse.json({ operatori });
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Scrittura: riservata all'amministrazione, come per le categorie.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { nome } = await leggiCorpo(req);
    const operatori = await addOperatore(nome);
    registraAttivita(req, { azione: "Operatore aggiunto", oggetto: String(nome).trim() });
    return NextResponse.json({ operatori });
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function DELETE(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const nome = nomeEsistente(req.nextUrl.searchParams.get("nome"), "Nome");
    const operatori = await removeOperatore(nome);
    registraAttivita(req, { azione: "Operatore tolto", oggetto: nome });
    return NextResponse.json({ operatori });
  } catch (err) {
    return rispostaErrore(err);
  }
}
