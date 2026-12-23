import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { catalogoAggiornato, leggiCatalogo } from "@/lib/catalogo";
import { listCategories } from "@/lib/categories";
import { countDevicesBySottocategoria, renameDeviceSottocategoria } from "@/lib/devices";
import { DatiNonValidi, euro, leggiCorpo, nomeEsistente, rigaDiTesto, rispostaErrore } from "@/lib/impostazioni-validazione";
import {
  addSottocategoria,
  listSottocategorie,
  removeSottocategoria,
  renameSottocategoria,
} from "@/lib/sottocategorie";
import { listTariffe, removeTariffa, renameTariffaSottocategoria, upsertTariffa } from "@/lib/tariffe";

export const runtime = "nodejs";

const uguali = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Serve al pannello "Impostazioni → Categorie" (richiede login, vedi proxy.ts).
export async function GET(req: NextRequest) {
  try {
    const categoria = req.nextUrl.searchParams.get("categoria");
    const { sottocategorie, tariffe } = await leggiCatalogo();
    return NextResponse.json({
      sottocategorie: sottocategorie
        .filter((s) => !categoria || uguali(s.categoria, categoria))
        .map((s) => ({
          ...s,
          tariffa:
            tariffe.find((t) => uguali(t.categoria, s.categoria) && uguali(t.sottocategoria ?? "", s.nome)) ?? null,
        })),
    });
  } catch (err) {
    return rispostaErrore(err);
  }
}

/**
 * Legge la tariffa dedicata dal corpo della richiesta, PRIMA di scrivere
 * qualunque cosa: un importo sbagliato non deve lasciare la sottocategoria
 * già creata o già rinominata.
 *
 * undefined = tariffa non nominata, si lascia com'è; null = campo svuotato
 * di proposito, si torna alla tariffa della categoria.
 */
function leggiTariffa(body: Record<string, unknown>) {
  if (body.importo === undefined) return undefined;
  const importo = euro(body.importo, "Tariffa dedicata");
  if (importo == null) return null;
  return {
    importo,
    unita: body.unita === "settimana" ? ("settimana" as const) : ("giorno" as const),
    nota: rigaDiTesto(body.nota, "Note", { max: 200, obbligatorio: false }) || null,
  };
}

async function applicaTariffa(
  categoria: string,
  nome: string,
  tariffa: ReturnType<typeof leggiTariffa>
): Promise<void> {
  if (tariffa === undefined) return;
  const existing = (await listTariffe()).find(
    (t) => uguali(t.categoria, categoria) && uguali(t.sottocategoria ?? "", nome)
  );
  if (tariffa) {
    // Questo form non gestisce consegna/ritiro (si imposta da Impostazioni →
    // Tariffe): va preservato com'era, non azzerato dal salvataggio qui.
    await upsertTariffa({
      categoria,
      sottocategoria: nome,
      ...tariffa,
      costoConsegna: existing?.costoConsegna ?? null,
    });
  } else if (existing) {
    await removeTariffa(categoria, nome);
  }
}

// Scrittura: riservata all'amministrazione.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await leggiCorpo(req);
    const richiesta = nomeEsistente(body.categoria, "Categoria");
    const nome = rigaDiTesto(body.nome, "Nome della sottocategoria");
    const tariffa = leggiTariffa(body);
    const categoria = (await listCategories()).find((c) => uguali(c, richiesta));
    if (!categoria) throw new DatiNonValidi(`Categoria "${richiesta}" non trovata: ricarica la pagina.`);
    await addSottocategoria(categoria, nome);
    if (tariffa) await applicaTariffa(categoria, nome, tariffa);
    registraAttivita(req, { azione: "Sottocategoria creata", oggetto: `${categoria} · ${nome}` });
    return NextResponse.json({ ok: true, catalogo: await catalogoAggiornato() });
  } catch (err) {
    return rispostaErrore(err);
  }
}

// Rinomina una sottocategoria e/o aggiorna la sua tariffa dedicata.
export async function PATCH(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await leggiCorpo(req);
    const categoria = nomeEsistente(body.categoria, "Categoria");
    const nome = nomeEsistente(body.nome, "Sottocategoria");
    const nuovoNome = rigaDiTesto(body.nuovoNome, "Nuovo nome", { obbligatorio: false }) || nome;
    const tariffa = leggiTariffa(body);
    const elenco = await listSottocategorie(categoria);
    if (!elenco.some((s) => uguali(s.nome, nome))) {
      throw new DatiNonValidi(`Sottocategoria "${nome}" non trovata: ricarica la pagina.`);
    }
    if (nuovoNome !== nome) {
      if (!uguali(nuovoNome, nome) && elenco.some((s) => uguali(s.nome, nuovoNome))) {
        throw new DatiNonValidi(`Esiste già la sottocategoria "${nuovoNome}" in "${categoria}".`);
      }
      // La voce dell'elenco per ultima: se Google si interrompe a metà, il
      // nome vecchio è ancora lì e ripetere completa il lavoro.
      await renameDeviceSottocategoria(categoria, nome, nuovoNome);
      await renameTariffaSottocategoria(categoria, nome, nuovoNome);
      await renameSottocategoria(categoria, nome, nuovoNome);
    }
    await applicaTariffa(categoria, nuovoNome, tariffa);
    registraAttivita(req, {
      azione: "Sottocategoria modificata",
      oggetto: `${categoria} · ${nuovoNome}`,
      dettaglio: nuovoNome !== nome ? `Prima: ${nome}` : undefined,
    });
    return NextResponse.json({ ok: true, catalogo: await catalogoAggiornato() });
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function DELETE(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const categoria = nomeEsistente(req.nextUrl.searchParams.get("categoria"), "Categoria");
    const nome = nomeEsistente(req.nextUrl.searchParams.get("nome"), "Sottocategoria");
    const inUse = await countDevicesBySottocategoria(categoria, nome);
    if (inUse > 0) {
      throw new DatiNonValidi(
        inUse === 1
          ? `Non puoi eliminare "${nome}": un ausilio la usa ancora. Cambia prima la sua sottocategoria.`
          : `Non puoi eliminare "${nome}": ${inUse} ausili la usano ancora. Cambia prima la loro sottocategoria.`
      );
    }
    // Non lasciare una tariffa "orfana" agganciata a una sottocategoria che
    // da Impostazioni risulta non esistere più.
    await removeTariffa(categoria, nome);
    await removeSottocategoria(categoria, nome);
    registraAttivita(req, { azione: "Sottocategoria eliminata", oggetto: `${categoria} · ${nome}` });
    return NextResponse.json({ ok: true, catalogo: await catalogoAggiornato() });
  } catch (err) {
    return rispostaErrore(err);
  }
}
