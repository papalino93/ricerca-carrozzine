"use client";

import { useRef, useState } from "react";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { useConfirm } from "./ConfirmDialog";

interface OperatoriManagerProps {
  initialOperatori: string[];
  onToast: (message: string) => void;
}

export function OperatoriManager({ initialOperatori, onToast }: OperatoriManagerProps) {
  const confirmAction = useConfirm();
  const [operatori, setOperatori] = useState(initialOperatori);
  const [nome, setNome] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/operatori", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Impossibile aggiungere l'operatore");
      setOperatori(body.operatori);
      onToast(`${nome.trim()} aggiunto agli operatori`);
      setNome("");
      // Di solito se ne inseriscono diversi di fila.
      inputRef.current?.focus();
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(operatore: string) {
    if (
      !(await confirmAction({
        title: `Rimuovere “${operatore}” dagli operatori?`,
        description: "Non comparirà più nelle nuove commesse. Quelle già assegnate a questo nome restano invariate.",
        confirmLabel: "Rimuovi operatore",
        tone: "danger",
      }))
    )
      return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/operatori?nome=${encodeURIComponent(operatore)}`, { method: "DELETE" });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Impossibile rimuovere l'operatore");
      setOperatori(body.operatori);
      onToast(`${operatore} rimosso dagli operatori`);
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel">
      <h2>Operatori</h2>
      <p className="hint imp-intro">
        I nomi da scegliere nel campo “Operatore” delle commesse. Non sono accessi: non servono per entrare nel
        gestionale.
      </p>

      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}

      {operatori.length === 0 ? (
        <p className="imp-vuoto">Nessun operatore: aggiungi qui sotto chi lavora al banco.</p>
      ) : (
        <ul className="imp-lista">
          {operatori.map((o) => (
            <li key={o} className="imp-voce">
              <span className="imp-voce-nome">{o}</span>
              <span className="imp-voce-azioni">
                <button
                  className="btn ghost imp-elimina"
                  type="button"
                  onClick={() => handleRemove(o)}
                  disabled={saving}
                  aria-label={`Rimuovi ${o}`}
                >
                  Rimuovi
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <form className="imp-aggiungi" onSubmit={handleAdd}>
        <div className="field">
          <label htmlFor="imp-nuovo-operatore">Nuovo operatore</label>
          <input
            id="imp-nuovo-operatore"
            ref={inputRef}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            maxLength={60}
            autoComplete="off"
            required
          />
        </div>
        <button className="btn primary" type="submit" disabled={saving || !nome.trim()}>
          Aggiungi
        </button>
      </form>
    </section>
  );
}
