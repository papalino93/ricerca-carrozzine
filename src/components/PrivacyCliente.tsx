"use client";

import { useId, useState } from "react";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { formatDateIt, todayIso } from "@/lib/dates";
import "@/app/styles/privacy.css";

export interface StatoPrivacyCliente {
  privacyFirmata: string | null;
  avvisiWhatsapp: boolean | null;
}

/** Dice se il cliente ha già firmato la privacy e permette di segnarlo. Finché
 * non lo è, il foglio da firmare esce insieme a contratti e commesse. */
export function PrivacyCliente({
  nome,
  stato,
  onChange,
  avviso,
}: {
  nome: string;
  stato: StatoPrivacyCliente;
  onChange: (nuovo: StatoPrivacyCliente) => void;
  /** Cosa succede adesso, detto nel punto in cui ci si trova. */
  avviso: string;
}) {
  const id = useId();
  const [modifica, setModifica] = useState(false);
  const [data, setData] = useState(stato.privacyFirmata ?? todayIso());
  const [whatsapp, setWhatsapp] = useState(stato.avvisiWhatsapp ?? false);
  const [salvando, setSalvando] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);

  async function salva(firmata: string | null) {
    if (salvando) return;
    setSalvando(true);
    setErrore(null);
    try {
      const res = await fetch("/api/clienti", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome, azione: "privacy", firmata, avvisiWhatsapp: whatsapp }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Salvataggio non riuscito");
      onChange({ privacyFirmata: body.client.privacyFirmata, avvisiWhatsapp: body.client.avvisiWhatsapp });
      setModifica(false);
    } catch (err) {
      setErrore(networkErrorMessage(err));
    } finally {
      setSalvando(false);
    }
  }

  if (stato.privacyFirmata && !modifica) {
    return (
      <div className="privacy-cliente firmata">
        <p>
          <b>Privacy firmata il {formatDateIt(stato.privacyFirmata)}</b>
          <span>{stato.avvisiWhatsapp ? "Avvisi: anche su WhatsApp" : "Avvisi: solo per telefono, non su WhatsApp"}</span>
        </p>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setData(stato.privacyFirmata ?? todayIso());
            setWhatsapp(stato.avvisiWhatsapp ?? false);
            setModifica(true);
          }}
        >
          Correggi
        </button>
      </div>
    );
  }

  return (
    <div className="privacy-cliente">
      <p>
        <b>{modifica ? "Correggi la privacy" : "Privacy non ancora firmata"}</b>
        {modifica ? null : <span>{avviso}</span>}
      </p>
      <div className="privacy-campi">
        <div className="field">
          <label htmlFor={`${id}-data`}>Firmata il</label>
          <input id={`${id}-data`} type="date" max={todayIso()} value={data} onChange={(e) => setData(e.target.value)} />
        </div>
        <label className="privacy-whatsapp">
          <input type="checkbox" checked={whatsapp} onChange={(e) => setWhatsapp(e.target.checked)} />
          Vuole gli avvisi su WhatsApp
        </label>
      </div>
      {errore ? (
        <p className="privacy-errore" role="alert">
          {errore}
        </p>
      ) : null}
      <div className="privacy-azioni">
        <button type="button" className="btn primary" disabled={salvando || !data} onClick={() => salva(data)}>
          {salvando ? "Salvataggio…" : modifica ? "Salva" : "Segna come firmata"}
        </button>
        {modifica ? (
          <>
            <button type="button" className="btn" disabled={salvando} onClick={() => salva(null)}>
              Non è firmata
            </button>
            <button type="button" className="btn ghost" disabled={salvando} onClick={() => setModifica(false)}>
              Annulla
            </button>
          </>
        ) : (
          <a className="btn" href={`/api/documento-privacy?nome=${encodeURIComponent(nome)}`} target="_blank" rel="noreferrer">
            Stampa solo la privacy
          </a>
        )}
      </div>
    </div>
  );
}
