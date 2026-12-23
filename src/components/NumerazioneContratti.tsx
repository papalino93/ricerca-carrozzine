"use client";

import { useEffect, useState } from "react";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import type { Numerazione } from "@/lib/numerazione";
import { useConfirm } from "./ConfirmDialog";

const num = (n: number) => n.toLocaleString("it-IT", { useGrouping: "always" } as Intl.NumberFormatOptions);

/** Impostazioni → Azienda: il numero del prossimo contratto di noleggio e il
 * modo di ripartire dall'inizio dopo le prove. */
export function NumerazioneContratti({ onToast }: { onToast: (message: string) => void }) {
  const confirmAction = useConfirm();
  const [stato, setStato] = useState<Numerazione | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await fetch("/api/noleggi/numerazione");
        const body = await readJson(res);
        if (!res.ok) throw new Error(body.error || "Numerazione non disponibile");
        if (vivo) setStato(body);
      } catch (err) {
        if (vivo) setError(networkErrorMessage(err));
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  async function riparti() {
    if (!stato || saving) return;
    const n = stato.usati.length;
    const ok = await confirmAction({
      title: `Ripartire dal n. ${num(stato.inizio)}?`,
      description:
        (n > 0
          ? `${n === 1 ? `Il contratto n. ${num(stato.usati[0])} già registrato verrà segnato` : `I ${n} contratti già registrati, dal n. ${num(stato.usati[0])} al n. ${num(stato.usati[n - 1])}, verranno segnati`} come “(prova)” nel registro. Fallo solo se sono tutte prove. `
          : "") + "Prima viene fatta una copia di sicurezza.",
      confirmLabel: `Sì, riparti da ${num(stato.inizio)}`,
      tone: "danger",
    });
    if (!ok) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/noleggi/numerazione", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usati: stato.usati }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Operazione non riuscita");
      setStato(body);
      onToast(`Il prossimo contratto sarà il n. ${num(body.prossimo)}`);
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const daAzzerare = stato != null && (stato.prossimo !== stato.inizio || stato.usati.length > 0);

  return (
    <section className="panel">
      <h2>Numerazione dei contratti di noleggio</h2>
      <p className="hint imp-intro">
        {stato ? (
          <>
            Il prossimo contratto sarà il <b>n. {num(stato.prossimo)}</b>. Il numero si assegna da solo.
          </>
        ) : error ? null : (
          "Leggo la numerazione…"
        )}
      </p>
      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}
      {stato && stato.inCorso.length > 0 ? (
        <p className="hint">
          Per ripartire da {num(stato.inizio)} vanno prima segnati come restituiti gli ausili noleggiati per prova:{" "}
          {stato.inCorso.map((d) => `${d.codice} (n. ${d.contratto})`).join(", ")}.
        </p>
      ) : daAzzerare ? (
        <button className="btn" type="button" onClick={riparti} disabled={saving}>
          {saving ? "Un momento, faccio la copia di sicurezza…" : `Riparti dal n. ${num(stato.inizio)}`}
        </button>
      ) : null}
    </section>
  );
}
