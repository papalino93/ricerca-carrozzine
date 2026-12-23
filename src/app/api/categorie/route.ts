import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { catalogoAggiornato } from "@/lib/catalogo";
import { addCategory, listCategories, removeCategory, renameCategory } from "@/lib/categories";
import { listDevices, modificaDispositivi } from "@/lib/devices";
import { DatiNonValidi, leggiCorpo, nomeEsistente, rigaDiTesto, rispostaErrore } from "@/lib/impostazioni-validazione";
import { removeSottocategorieDiCategoria, renameCategoriaInSottocategorie } from "@/lib/sottocategorie";
import { removeTariffeDiCategoria, renameCategoriaInTariffe } from "@/lib/tariffe";

export const runtime = "nodejs";

const uguali = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Serve al filtro categoria della pagina di ricerca (richiede login, vedi proxy.ts).
export async function GET() {
  try {
    const categories = await listCategories();
    return NextResponse.json({ categories });
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Scrittura: riservata all'amministrazione.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { nome } = await leggiCorpo(req);
    const categories = await addCategory(nome);
    registraAttivita(req, { azione: "Categoria creata", oggetto: String(nome).trim() });
    return NextResponse.json({ categories, catalogo: await catalogoAggiornato() });
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Rinomina una categoria ovunque sia usata: ausili, sottocategorie, tariffe.
// Prima l'unico modo di correggere un refuso era creare una categoria nuova
// e riaprire uno per uno tutti gli ausili.
export async function PATCH(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await leggiCorpo(req);
    const nome = nomeEsistente(body.nome, "Categoria");
    const nuovoNome = rigaDiTesto(body.nuovoNome, "Nuovo nome della categoria");
    const categories = await listCategories();
    const attuale = categories.find((c) => uguali(c, nome));
    if (!attuale) throw new DatiNonValidi(`Categoria "${nome}" non trovata: ricarica la pagina.`);
    if (categories.some((c) => c !== attuale && uguali(c, nuovoNome))) {
      throw new DatiNonValidi(`Esiste già una categoria "${nuovoNome}".`);
    }

    if (attuale !== nuovoNome) {
      // L'elenco delle categorie si aggiorna per ultimo: se Google si
      // interrompe a metà, la voce vecchia è ancora lì e ripetere
      // l'operazione completa i passaggi mancanti.
      await modificaDispositivi(async (devices) =>
        devices.some((d) => uguali(d.categoria, attuale))
          ? devices.map((d) => (uguali(d.categoria, attuale) ? { ...d, categoria: nuovoNome } : d))
          : null
      );
      await renameCategoriaInSottocategorie(attuale, nuovoNome);
      await renameCategoriaInTariffe(attuale, nuovoNome);
      await renameCategory(attuale, nuovoNome);
      registraAttivita(req, { azione: "Categoria rinominata", oggetto: nuovoNome, dettaglio: `Prima: ${attuale}` });
    }
    return NextResponse.json({ ok: true, catalogo: await catalogoAggiornato() });
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function DELETE(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const nome = nomeEsistente(req.nextUrl.searchParams.get("nome"), "Categoria");
    const [devices, esistenti] = await Promise.all([listDevices(), listCategories()]);
    if (!esistenti.some((c) => uguali(c, nome))) {
      throw new DatiNonValidi(`Categoria "${nome}" non trovata: ricarica la pagina.`);
    }
    const inUse = devices.filter((d) => uguali(d.categoria, nome)).length;
    if (inUse > 0) {
      throw new DatiNonValidi(
        inUse === 1
          ? `Non puoi eliminare "${nome}": un ausilio la usa ancora. Cambia prima la sua categoria.`
          : `Non puoi eliminare "${nome}": ${inUse} ausili la usano ancora. Cambia prima la loro categoria.`
      );
    }
    if (esistenti.length === 1) throw new DatiNonValidi("Deve restare almeno una categoria.");

    // Nessun ausilio usa più questa categoria: le sue sottocategorie e le
    // sue tariffe resterebbero voci orfane. La categoria si toglie per
    // ultima, così un'interruzione a metà si recupera ripetendo.
    await removeTariffeDiCategoria(nome);
    await removeSottocategorieDiCategoria(nome);
    const categories = await removeCategory(nome);
    registraAttivita(req, { azione: "Categoria eliminata", oggetto: nome });
    return NextResponse.json({ categories, catalogo: await catalogoAggiornato() });
  } catch (err) {
    return rispostaErrore(err);
  }
}
