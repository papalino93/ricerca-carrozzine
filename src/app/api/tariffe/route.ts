import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { catalogoAggiornato } from "@/lib/catalogo";
import { DatiNonValidi, euro, leggiCorpo, nomeEsistente, rigaDiTesto, rispostaErrore } from "@/lib/impostazioni-validazione";
import { listTariffe, removeTariffa, upsertTariffa } from "@/lib/tariffe";

export const runtime = "nodejs";

// Serve al promemoria di tariffa nei form di noleggio (richiede login, vedi proxy.ts).
export async function GET() {
  try {
    const tariffe = await listTariffe();
    return NextResponse.json({ tariffe });
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Scrittura: riservata all'amministrazione.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await leggiCorpo(req);
    const importo = euro(body.importo, "Importo");
    if (importo == null) throw new DatiNonValidi("Importo: campo obbligatorio.");
    const categoria = nomeEsistente(body.categoria, "Categoria");
    const sottocategoria = rigaDiTesto(body.sottocategoria, "Sottocategoria", { obbligatorio: false }) || null;
    const tariffe = await upsertTariffa({
      categoria,
      sottocategoria,
      importo,
      unita: body.unita === "settimana" ? "settimana" : "giorno",
      nota: rigaDiTesto(body.nota, "Note", { max: 200, obbligatorio: false }) || null,
      costoConsegna: euro(body.costoConsegna, "Consegna e ritiro", { consentiZero: true }),
    });
    registraAttivita(req, {
      azione: "Tariffa salvata",
      oggetto: [categoria, sottocategoria].filter(Boolean).join(" · "),
      dettaglio: `${importo} € ${body.unita === "settimana" ? "a settimana" : "al giorno"}`,
    });
    return NextResponse.json({ tariffe, catalogo: await catalogoAggiornato() });
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function DELETE(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const categoria = nomeEsistente(req.nextUrl.searchParams.get("categoria"), "Categoria");
    const sottocategoria = req.nextUrl.searchParams.get("sottocategoria");
    const tariffe = await removeTariffa(categoria, sottocategoria || null);
    registraAttivita(req, {
      azione: "Tariffa eliminata",
      oggetto: [categoria, sottocategoria].filter(Boolean).join(" · "),
    });
    return NextResponse.json({ tariffe, catalogo: await catalogoAggiornato() });
  } catch (err) {
    return rispostaErrore(err);
  }
}
