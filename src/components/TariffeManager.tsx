"use client";

import { useState } from "react";
import type { Catalogo } from "@/lib/catalogo";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { parseNumero } from "@/lib/importo";
import { fmtEuro, fmtTariffa, type Tariffa, type TariffaUnita } from "@/lib/tariffe-types";
import { AutocompleteInput } from "./AutocompleteInput";
import { useConfirm } from "./ConfirmDialog";

interface TariffeManagerProps {
  catalogo: Catalogo;
  onCatalogo: (c: Catalogo) => void;
  onToast: (message: string) => void;
}

const EMPTY_FORM = {
  categoria: "",
  sottocategoria: "",
  importo: "",
  unita: "giorno" as TariffaUnita,
  nota: "",
  costoConsegna: "",
};

const uguali = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const chiave = (t: { categoria: string; sottocategoria: string | null }) =>
  `${t.categoria.trim().toLowerCase()}::${(t.sottocategoria ?? "").trim().toLowerCase()}`;
const nomeTariffa = (t: { categoria: string; sottocategoria: string | null }) =>
  t.sottocategoria ? `${t.categoria} · ${t.sottocategoria}` : t.categoria;

export function TariffeManager({ catalogo, onCatalogo, onToast }: TariffeManagerProps) {
  const confirmAction = useConfirm();
  const { tariffe, categorie } = catalogo;
  // Chiuso, oppure aperto su una tariffa esistente ("modifica") o nuova. Il
  // modulo compare al posto della riga: prima stava in fondo all'elenco, e
  // premendo "Modifica" su una riga alta sembrava non succedere niente.
  const [form, setForm] = useState<(typeof EMPTY_FORM & { modifica: string | null }) | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const gruppi: { categoria: string; voci: Tariffa[] }[] = [];
  for (const t of tariffe) {
    const gruppo = gruppi.find((g) => uguali(g.categoria, t.categoria));
    if (gruppo) gruppo.voci.push(t);
    else gruppi.push({ categoria: t.categoria, voci: [t] });
  }
  gruppi.sort((a, b) => a.categoria.localeCompare(b.categoria, "it"));
  // Prima la tariffa generale, poi quelle delle sottocategorie.
  for (const g of gruppi) {
    g.voci.sort((a, b) => (a.sottocategoria ?? "").localeCompare(b.sottocategoria ?? "", "it"));
  }
  const senzaTariffa = categorie.filter((c) => !gruppi.some((g) => uguali(g.categoria, c)));

  function apriNuova(categoria = "") {
    setError(null);
    setForm({ ...EMPTY_FORM, categoria, modifica: null });
  }

  function apriModifica(t: Tariffa) {
    setError(null);
    setForm({
      modifica: chiave(t),
      categoria: t.categoria,
      sottocategoria: t.sottocategoria ?? "",
      importo: String(t.importo).replace(".", ","),
      unita: t.unita,
      nota: t.nota ?? "",
      costoConsegna: t.costoConsegna != null ? String(t.costoConsegna).replace(".", ",") : "",
    });
  }

  function chiudi() {
    setForm(null);
    setError(null);
  }

  async function invia(url: string, init: RequestInit, messaggio: string) {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Salvataggio non riuscito");
      onCatalogo(body.catalogo ?? { ...catalogo, tariffe: body.tariffe });
      onToast(messaggio);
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
    if (!form.categoria) {
      setError("Scegli la categoria.");
      return;
    }
    // parseNumero, non Number(x.replace(",", ".")): accetta anche il punto
    // delle migliaia e il simbolo dell'euro.
    const importo = parseNumero(form.importo);
    if (importo == null || importo <= 0) {
      setError("Importo non valido: scrivi solo la cifra, con la virgola per i centesimi (es. 12,50).");
      return;
    }
    const costoConsegna = parseNumero(form.costoConsegna);
    // Senza questo controllo una cifra illeggibile veniva scartata in
    // silenzio, e la tariffa restava salvata senza costo di consegna.
    if (form.costoConsegna.trim() && (costoConsegna == null || costoConsegna < 0)) {
      setError("Consegna e ritiro: scrivi solo la cifra (es. 25), o lascia vuoto se non si applica.");
      return;
    }

    const nuova = { categoria: form.categoria, sottocategoria: form.sottocategoria.trim() || null };
    const doppione = form.modifica ? undefined : tariffe.find((t) => chiave(t) === chiave(nuova));
    if (
      doppione &&
      !(await confirmAction({
        title: `“${nomeTariffa(doppione)}” ha già una tariffa`,
        description: `Oggi è ${fmtTariffa(doppione)}. Vuoi sostituirla con quella nuova?`,
        confirmLabel: "Sostituisci",
      }))
    )
      return;

    await invia(
      "/api/tariffe",
      {
        method: "POST",
        body: JSON.stringify({ ...nuova, importo, unita: form.unita, nota: form.nota || null, costoConsegna }),
      },
      `Tariffa “${nomeTariffa(nuova)}” salvata`
    );
  }

  async function handleRemove(t: Tariffa) {
    const generale = t.sottocategoria
      ? tariffe.find((x) => uguali(x.categoria, t.categoria) && !x.sottocategoria)
      : undefined;
    const ok = await confirmAction({
      title: `Eliminare la tariffa “${nomeTariffa(t)}”?`,
      description: generale
        ? `Per questi ausili varrà quella generale di ${t.categoria}, ${fmtTariffa(generale)}.`
        : "Nei nuovi noleggi l'importo andrà scritto a mano. Quelli in corso non cambiano.",
      confirmLabel: "Elimina tariffa",
      tone: "danger",
    });
    if (!ok) return;
    const params = new URLSearchParams({ categoria: t.categoria });
    if (t.sottocategoria) params.set("sottocategoria", t.sottocategoria);
    await invia(`/api/tariffe?${params}`, { method: "DELETE" }, `Tariffa “${nomeTariffa(t)}” eliminata`);
  }

  const modulo = form ? (
    <form className="imp-modulo" onSubmit={handleSubmit}>
      <h3>
        {form.modifica
          ? `Modifica “${nomeTariffa({ categoria: form.categoria, sottocategoria: form.sottocategoria || null })}”`
          : "Nuova tariffa"}
      </h3>
      {/* Categoria e sottocategoria identificano la riga: in modifica non si
          toccano, o si creerebbe una seconda tariffa. */}
      {form.modifica ? null : (
        <div className="field-row">
          <div className="field">
            <label htmlFor="imp-tariffa-categoria">Categoria</label>
            <select
              id="imp-tariffa-categoria"
              value={form.categoria}
              onChange={(e) => setForm({ ...form, categoria: e.target.value, sottocategoria: "" })}
              autoFocus={!form.categoria}
              required
            >
              <option value="">Scegli…</option>
              {categorie.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="imp-tariffa-sotto">Sottocategoria (facoltativa)</label>
            <AutocompleteInput
              id="imp-tariffa-sotto"
              value={form.sottocategoria}
              onChange={(v) => setForm({ ...form, sottocategoria: v })}
              options={catalogo.sottocategorie
                .filter((s) => uguali(s.categoria, form.categoria))
                .map((s) => ({ value: s.nome }))}
              placeholder="vuoto = tutta la categoria"
            />
          </div>
        </div>
      )}
      <div className="field-row">
        <div className="field">
          <label htmlFor="imp-tariffa-importo">Importo</label>
          <div className="field-euro">
            <span className="field-euro-sign" aria-hidden="true">
              €
            </span>
            <input
              id="imp-tariffa-importo"
              value={form.importo}
              onChange={(e) => setForm({ ...form, importo: e.target.value })}
              inputMode="decimal"
              placeholder="es. 3,50"
              autoComplete="off"
              autoFocus={Boolean(form.categoria)}
              required
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="imp-tariffa-unita">Unità</label>
          <select
            id="imp-tariffa-unita"
            value={form.unita}
            onChange={(e) => setForm({ ...form, unita: e.target.value as TariffaUnita })}
          >
            <option value="giorno">Al giorno</option>
            <option value="settimana">Alla settimana</option>
          </select>
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="imp-tariffa-consegna">Consegna e ritiro (facoltativo)</label>
          <div className="field-euro">
            <span className="field-euro-sign" aria-hidden="true">
              €
            </span>
            <input
              id="imp-tariffa-consegna"
              value={form.costoConsegna}
              onChange={(e) => setForm({ ...form, costoConsegna: e.target.value })}
              inputMode="decimal"
              placeholder="vuoto se non si applica"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="imp-tariffa-note">Note (facoltative)</label>
          <input
            id="imp-tariffa-note"
            value={form.nota}
            onChange={(e) => setForm({ ...form, nota: e.target.value })}
            placeholder="es. + 35 € materassino"
            maxLength={200}
            autoComplete="off"
          />
        </div>
      </div>
      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}
      <div className="card-actions">
        <button className="btn primary" type="submit" disabled={saving}>
          {saving ? "Salvataggio…" : form.modifica ? "Salva modifiche" : "Aggiungi tariffa"}
        </button>
        <button className="btn ghost" type="button" onClick={chiudi} disabled={saving}>
          Annulla
        </button>
      </div>
    </form>
  ) : null;

  return (
    <section className="panel">
      <div className="imp-testata">
        <h2>Tariffe di noleggio</h2>
        {!form || form.modifica ? (
          <button className="btn primary" type="button" onClick={() => apriNuova()} disabled={saving}>
            + Nuova tariffa
          </button>
        ) : null}
      </div>
      <p className="hint imp-intro">
        Vengono proposte quando si apre un noleggio e si possono cambiare per il singolo cliente. Una sottocategoria con
        la sua tariffa ha la precedenza su quella generale.
      </p>

      {form && !form.modifica ? modulo : null}
      {error && !form ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}

      {senzaTariffa.length > 0 ? (
        <div className="imp-suggerimento">
          <span>Senza tariffa:</span>
          {senzaTariffa.map((c) => (
            <button key={c} className="chip" type="button" onClick={() => apriNuova(c)} disabled={saving}>
              + {c}
            </button>
          ))}
        </div>
      ) : null}

      {gruppi.length === 0 ? <p className="imp-vuoto">Nessuna tariffa: l&apos;importo si scrive a mano ogni volta.</p> : null}

      {gruppi.map((g) => (
        <div className="imp-gruppo" key={g.categoria.trim().toLowerCase()}>
          <h3>
            {g.categoria}
            {!categorie.some((c) => uguali(c, g.categoria)) ? (
              <span className="imp-etichetta">categoria non in elenco</span>
            ) : null}
          </h3>
          <ul className="imp-lista">
            {g.voci.map((t) => {
              const k = chiave(t);
              if (form?.modifica === k) return <li key={k}>{modulo}</li>;
              const extra = [
                t.costoConsegna != null ? `consegna e ritiro ${fmtEuro(t.costoConsegna)}` : null,
                t.nota,
              ].filter(Boolean);
              return (
                <li key={k} className="imp-voce">
                  <span className="imp-tariffa">
                    <span className="imp-tariffa-per">{t.sottocategoria ?? "Tariffa generale"}</span>
                    <b>{fmtTariffa(t)}</b>
                    {extra.length > 0 ? <span className="imp-voce-info">{extra.join(" · ")}</span> : null}
                  </span>
                  <span className="imp-voce-azioni">
                    <button
                      className="btn"
                      type="button"
                      onClick={() => apriModifica(t)}
                      disabled={saving}
                      aria-label={`Modifica ${nomeTariffa(t)}`}
                    >
                      Modifica
                    </button>
                    <button
                      className="btn ghost imp-elimina"
                      type="button"
                      onClick={() => handleRemove(t)}
                      disabled={saving}
                      aria-label={`Elimina ${nomeTariffa(t)}`}
                    >
                      Elimina
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
