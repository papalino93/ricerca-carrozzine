"use client";

import { useState } from "react";
import type { Catalogo } from "@/lib/catalogo";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { useConfirm } from "./ConfirmDialog";
import { SottocategorieManager } from "./SottocategorieManager";

interface CategoriesManagerProps {
  catalogo: Catalogo;
  onCatalogo: (c: Catalogo) => void;
  onToast: (message: string) => void;
}

const uguali = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const quanti = (n: number, uno: string, molti: string) => (n === 1 ? `1 ${uno}` : `${n} ${molti}`);

export function CategoriesManager({ catalogo, onCatalogo, onToast }: CategoriesManagerProps) {
  const confirmAction = useConfirm();
  const [nome, setNome] = useState("");
  const [saving, setSaving] = useState(false);
  // "voce" null = errore dell'aggiunta, mostrato accanto al suo campo.
  const [error, setError] = useState<{ voce: string | null; testo: string } | null>(null);
  // Una sola categoria aperta alla volta: ognuna ha il suo modulo, due
  // insieme confonderebbero più che aiutare.
  const [aperta, setAperta] = useState<string | null>(null);
  const [rinomina, setRinomina] = useState<{ categoria: string; nome: string } | null>(null);

  /** Esegue una modifica e allinea la pagina. true se è riuscita. */
  async function invia(voce: string | null, url: string, init: RequestInit, messaggio: string): Promise<boolean> {
    if (saving) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Operazione non riuscita");
      if (body.catalogo) onCatalogo(body.catalogo);
      onToast(body.catalogo ? messaggio : `${messaggio}. Ricarica la pagina per vederlo.`);
      return true;
    } catch (err) {
      setError({ voce, testo: networkErrorMessage(err) });
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const ok = await invia(
      null,
      "/api/categorie",
      { method: "POST", body: JSON.stringify({ nome }) },
      `Categoria “${nome.trim()}” aggiunta`
    );
    if (ok) setNome("");
  }

  async function handleRename(e: React.FormEvent) {
    e.preventDefault();
    if (!rinomina) return;
    const { categoria, nome: nuovoNome } = rinomina;
    if (nuovoNome.trim() === categoria) {
      setRinomina(null);
      return;
    }
    const ok = await invia(
      categoria,
      "/api/categorie",
      { method: "PATCH", body: JSON.stringify({ nome: categoria, nuovoNome }) },
      `“${categoria}” ora si chiama “${nuovoNome.trim()}”`
    );
    if (ok) setRinomina(null);
  }

  async function handleRemove(categoria: string) {
    const sotto = catalogo.sottocategorie.filter((s) => uguali(s.categoria, categoria)).length;
    const tariffe = catalogo.tariffe.filter((t) => uguali(t.categoria, categoria)).length;
    const insieme = [
      sotto > 0 ? quanti(sotto, "sottocategoria", "sottocategorie") : null,
      tariffe > 0 ? quanti(tariffe, "tariffa", "tariffe") : null,
    ].filter(Boolean);
    const conferma = await confirmAction({
      title: `Eliminare la categoria “${categoria}”?`,
      description:
        insieme.length > 0
          ? `Verranno eliminate anche ${insieme.join(" e ")} di questa categoria. Non si può annullare.`
          : "Nessun ausilio la usa. Non si può annullare.",
      confirmLabel: "Elimina categoria",
      tone: "danger",
    });
    if (!conferma) return;
    await invia(
      categoria,
      `/api/categorie?nome=${encodeURIComponent(categoria)}`,
      { method: "DELETE" },
      `Categoria “${categoria}” eliminata`
    );
  }

  return (
    <section className="panel">
      <h2>Categorie degli ausili</h2>
      <p className="hint imp-intro">
        Servono a filtrare la ricerca e a scegliere la tariffa. Apri una categoria per vederne le sottocategorie.
      </p>

      <form className="imp-aggiungi in-testa" onSubmit={handleAdd}>
        <div className="field">
          <label htmlFor="imp-nuova-categoria">Nuova categoria</label>
          <input
            id="imp-nuova-categoria"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            maxLength={80}
            placeholder="es. Rollatori"
            autoComplete="off"
            required
          />
        </div>
        <button className="btn primary" type="submit" disabled={saving || !nome.trim()}>
          Aggiungi
        </button>
      </form>
      {error && error.voce === null ? (
        <div className="banner error" role="alert">
          {error.testo}
        </div>
      ) : null}

      <ul className="imp-lista">
        {catalogo.categorie.map((c, i) => {
          const ausili = catalogo.ausiliPerCategoria[c.trim().toLowerCase()] ?? 0;
          const sotto = catalogo.sottocategorie.filter((s) => uguali(s.categoria, c));
          const isAperta = aperta === c;
          const inRinomina = rinomina?.categoria === c;
          return (
            <li key={c}>
              <div className="imp-voce">
                {inRinomina ? (
                  <form className="imp-rinomina" onSubmit={handleRename}>
                    <div className="field">
                      <label htmlFor="imp-rinomina-categoria">Nuovo nome</label>
                      <input
                        id="imp-rinomina-categoria"
                        value={rinomina.nome}
                        onChange={(e) => setRinomina({ categoria: c, nome: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setRinomina(null);
                        }}
                        maxLength={80}
                        autoComplete="off"
                        autoFocus
                        required
                      />
                    </div>
                    <div className="card-actions">
                      <button className="btn primary" type="submit" disabled={saving || !rinomina.nome.trim()}>
                        {saving ? "Salvataggio…" : "Salva"}
                      </button>
                      <button className="btn ghost" type="button" onClick={() => setRinomina(null)} disabled={saving}>
                        Annulla
                      </button>
                    </div>
                    <p className="hint">
                      Cambia anche su ausili, sottocategorie e tariffe. Il registro dei noleggi passati resta com&apos;è.
                    </p>
                  </form>
                ) : (
                  <>
                    <button
                      className="imp-apri"
                      type="button"
                      onClick={() => setAperta(isAperta ? null : c)}
                      aria-expanded={isAperta}
                      aria-controls={`imp-sotto-${i}`}
                    >
                      <span className="imp-freccia" aria-hidden="true" />
                      <span>
                        <span className="imp-voce-nome">{c}</span>
                        <span className="imp-voce-info">
                          {ausili === 0 ? "nessun ausilio" : quanti(ausili, "ausilio", "ausili")}
                          {sotto.length > 0 ? ` · ${quanti(sotto.length, "sottocategoria", "sottocategorie")}` : ""}
                        </span>
                      </span>
                    </button>
                    <span className="imp-voce-azioni">
                      <button
                        className="btn"
                        type="button"
                        onClick={() => {
                          setError(null);
                          setRinomina({ categoria: c, nome: c });
                        }}
                        disabled={saving}
                        aria-label={`Rinomina ${c}`}
                      >
                        Rinomina
                      </button>
                      {/* Con ausili ancora assegnati il server la rifiuterebbe
                          comunque: niente pulsante che porta solo a un errore. */}
                      {ausili === 0 && catalogo.categorie.length > 1 ? (
                        <button
                          className="btn ghost imp-elimina"
                          type="button"
                          onClick={() => handleRemove(c)}
                          disabled={saving}
                          aria-label={`Elimina ${c}`}
                        >
                          Elimina
                        </button>
                      ) : null}
                    </span>
                  </>
                )}
              </div>
              {error?.voce === c ? (
                <div className="banner error" role="alert">
                  {error.testo}
                </div>
              ) : null}
              <div id={`imp-sotto-${i}`} hidden={!isAperta}>
                {isAperta ? (
                  <SottocategorieManager categoria={c} catalogo={catalogo} onCatalogo={onCatalogo} onToast={onToast} />
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="hint">Una categoria si può eliminare solo quando nessun ausilio la usa più.</p>
    </section>
  );
}
