"use client";

import { useState } from "react";
import type { Catalogo, VoceSottocategoria } from "@/lib/catalogo";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { parseNumero } from "@/lib/importo";
import { fmtTariffa, type TariffaUnita } from "@/lib/tariffe-types";
import { useConfirm } from "./ConfirmDialog";

interface SottocategorieManagerProps {
  categoria: string;
  catalogo: Catalogo;
  onCatalogo: (c: Catalogo) => void;
  onToast: (message: string) => void;
}

const EMPTY_FORM = { nome: "", importo: "", unita: "giorno" as TariffaUnita, nota: "" };
const uguali = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Le sottocategorie di UNA categoria, mostrate quando la si apre da
 * CategoriesManager. La tariffa dedicata è la stessa che si vede nella
 * scheda Tariffe, non un elenco separato.
 */
export function SottocategorieManager({ categoria, catalogo, onCatalogo, onToast }: SottocategorieManagerProps) {
  const confirmAction = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Chiuso, o aperto per aggiungere (editing null) o modificare.
  const [form, setForm] = useState<(typeof EMPTY_FORM & { editing: string | null }) | null>(null);

  const voci = catalogo.sottocategorie.filter((s) => uguali(s.categoria, categoria));
  const tariffaDi = (nome: string) =>
    catalogo.tariffe.find((t) => uguali(t.categoria, categoria) && uguali(t.sottocategoria ?? "", nome)) ?? null;
  const tariffaGenerale = catalogo.tariffe.find((t) => uguali(t.categoria, categoria) && !t.sottocategoria);

  function startEdit(voce: VoceSottocategoria) {
    const tariffa = tariffaDi(voce.nome);
    setError(null);
    setForm({
      editing: voce.nome,
      nome: voce.nome,
      importo: tariffa ? String(tariffa.importo).replace(".", ",") : "",
      unita: tariffa?.unita ?? "giorno",
      nota: tariffa?.nota ?? "",
    });
  }

  async function invia(url: string, init: RequestInit, messaggio: string): Promise<void> {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Salvataggio non riuscito");
      if (body.catalogo) onCatalogo(body.catalogo);
      onToast(body.catalogo ? messaggio : `${messaggio}. Ricarica la pagina per vederlo.`);
      setForm(null);
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    // Un importo illeggibile qui diventava NaN, cioè null nel JSON, cioè
    // "togli la tariffa": scrivere "3,50 al giorno" la cancellava in
    // silenzio. Ora si ferma prima.
    const importo = parseNumero(form.importo);
    if (form.importo.trim() && (importo == null || importo <= 0)) {
      setError("Tariffa non valida: scrivi solo l'importo, con la virgola per i centesimi (es. 3,50).");
      return;
    }
    await invia(
      "/api/sottocategorie",
      {
        method: form.editing ? "PATCH" : "POST",
        body: JSON.stringify({
          categoria,
          nome: form.editing ?? form.nome,
          nuovoNome: form.editing ? form.nome : undefined,
          importo,
          unita: form.unita,
          nota: form.nota || null,
        }),
      },
      form.editing ? `“${form.nome.trim()}” aggiornata` : `Sottocategoria “${form.nome.trim()}” aggiunta`
    );
  }

  async function handleRemove(voce: VoceSottocategoria) {
    const ok = await confirmAction({
      title: `Eliminare la sottocategoria “${voce.nome}”?`,
      description: tariffaDi(voce.nome)
        ? "Verrà eliminata anche la sua tariffa dedicata. Non si può annullare."
        : "Nessun ausilio la usa. Non si può annullare.",
      confirmLabel: "Elimina sottocategoria",
      tone: "danger",
    });
    if (!ok) return;
    const params = new URLSearchParams({ categoria, nome: voce.nome });
    await invia(`/api/sottocategorie?${params}`, { method: "DELETE" }, `Sottocategoria “${voce.nome}” eliminata`);
  }

  const modulo = form ? (
    <form className="imp-modulo" onSubmit={handleSubmit}>
      <h4>{form.editing ? `Modifica “${form.editing}”` : `Nuova sottocategoria di ${categoria}`}</h4>
      <div className="field-row">
        <div className="field">
          <label htmlFor="imp-sotto-nome">Nome</label>
          <input
            id="imp-sotto-nome"
            value={form.nome}
            onChange={(e) => setForm({ ...form, nome: e.target.value })}
            maxLength={80}
            autoComplete="off"
            autoFocus
            required
          />
        </div>
        <div className="field">
          <label htmlFor="imp-sotto-importo">Tariffa dedicata (facoltativa)</label>
          <div className="field-euro">
            <span className="field-euro-sign" aria-hidden="true">
              €
            </span>
            <input
              id="imp-sotto-importo"
              inputMode="decimal"
              value={form.importo}
              onChange={(e) => setForm({ ...form, importo: e.target.value })}
              autoComplete="off"
              aria-describedby="imp-sotto-nota"
            />
          </div>
          <p id="imp-sotto-nota" className="hint">
            {tariffaGenerale
              ? `Vuoto: vale quella della categoria, ${fmtTariffa(tariffaGenerale)}.`
              : "La categoria non ha una tariffa generale."}
          </p>
        </div>
      </div>
      {form.importo.trim() ? (
        <div className="field-row">
          <div className="field">
            <label htmlFor="imp-sotto-unita">Unità</label>
            <select
              id="imp-sotto-unita"
              value={form.unita}
              onChange={(e) => setForm({ ...form, unita: e.target.value as TariffaUnita })}
            >
              <option value="giorno">Al giorno</option>
              <option value="settimana">Alla settimana</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="imp-sotto-note">Note (facoltative)</label>
            <input
              id="imp-sotto-note"
              value={form.nota}
              onChange={(e) => setForm({ ...form, nota: e.target.value })}
              maxLength={200}
              autoComplete="off"
            />
          </div>
        </div>
      ) : null}
      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}
      <div className="card-actions">
        <button className="btn primary" type="submit" disabled={saving}>
          {saving ? "Salvataggio…" : form.editing ? "Salva modifiche" : "Aggiungi"}
        </button>
        <button
          className="btn ghost"
          type="button"
          onClick={() => {
            setForm(null);
            setError(null);
          }}
          disabled={saving}
        >
          Annulla
        </button>
      </div>
    </form>
  ) : null;

  return (
    <div className="subrow-panel">
      {error && !form ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}

      {voci.length === 0 ? (
        <p className="imp-vuoto">
          Nessuna sottocategoria. Servono quando alcuni ausili hanno un prezzo diverso (es. “Elettrica”).
        </p>
      ) : (
        <ul className="imp-lista">
          {voci.map((voce) => {
            const tariffa = tariffaDi(voce.nome);
            if (form?.editing === voce.nome) return <li key={voce.nome}>{modulo}</li>;
            return (
              <li key={voce.nome} className="imp-voce">
                <span>
                  <span className="imp-voce-nome">{voce.nome}</span>
                  <span className="imp-voce-info">
                    {voce.ausili === 0 ? "nessun ausilio" : voce.ausili === 1 ? "1 ausilio" : `${voce.ausili} ausili`}
                    {" · "}
                    {tariffa ? fmtTariffa(tariffa) : "tariffa della categoria"}
                  </span>
                  {!voce.inElenco ? (
                    <span className="imp-avviso-campo">Scritta su qualche ausilio ma non ancora in elenco.</span>
                  ) : null}
                </span>
                <span className="imp-voce-azioni">
                  {voce.inElenco ? (
                    <button
                      className="btn"
                      type="button"
                      onClick={() => startEdit(voce)}
                      disabled={saving}
                      aria-label={`Modifica ${voce.nome}`}
                    >
                      Modifica
                    </button>
                  ) : (
                    <button
                      className="btn"
                      type="button"
                      onClick={() =>
                        invia(
                          "/api/sottocategorie",
                          { method: "POST", body: JSON.stringify({ categoria, nome: voce.nome }) },
                          `Sottocategoria “${voce.nome}” aggiunta all'elenco`
                        )
                      }
                      disabled={saving}
                      aria-label={`Aggiungi ${voce.nome} all'elenco`}
                    >
                      Aggiungi all&apos;elenco
                    </button>
                  )}
                  {voce.inElenco && voce.ausili === 0 ? (
                    <button
                      className="btn ghost imp-elimina"
                      type="button"
                      onClick={() => handleRemove(voce)}
                      disabled={saving}
                      aria-label={`Elimina ${voce.nome}`}
                    >
                      Elimina
                    </button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {form && !form.editing ? modulo : null}
      {!form ? (
        <button
          className="btn"
          type="button"
          onClick={() => {
            setError(null);
            setForm({ ...EMPTY_FORM, editing: null });
          }}
          disabled={saving}
        >
          + Nuova sottocategoria
        </button>
      ) : null}
    </div>
  );
}
