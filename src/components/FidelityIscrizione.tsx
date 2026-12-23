"use client";

import { useRef, useState } from "react";
import type { ClientRecord } from "@/lib/clients";
import type { FidelityClient } from "@/lib/fidelity-types";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";

interface FidelityIscrizioneProps {
  clients: FidelityClient[];
  /** Ricerca rimasta senza risultati: è quasi sempre il nome (o il numero)
   * della persona da iscrivere, inutile farlo riscrivere. */
  ricerca: string;
  onIscritto: (nome: string, clients: ClientRecord[]) => void;
  onEsistente: (nome: string) => void;
  onAnnulla: () => void;
}

const pulisci = (s: string) => s.trim().replace(/\s+/g, " ");
const chiave = (s: string) => pulisci(s).toLowerCase();
/** Ultime 9 cifre: così "+39 333…" e "333…" risultano lo stesso numero. */
const chiaveTelefono = (s: string | null) => (s ?? "").replace(/\D/g, "").slice(-9);

function precompila(ricerca: string) {
  const testo = pulisci(ricerca);
  if (/^[\d\s+./-]+$/.test(testo)) {
    return { cognome: "", nome: "", cellulare: testo.replace(/\D/g, "").length >= 9 ? testo : "", email: "" };
  }
  if (/\d/.test(testo)) return { cognome: "", nome: "", cellulare: "", email: "" };
  const [cognome = "", ...resto] = testo.split(" ");
  return { cognome, nome: resto.join(" "), cellulare: "", email: "" };
}

export function FidelityIscrizione({
  clients,
  ricerca,
  onIscritto,
  onEsistente,
  onAnnulla,
}: FidelityIscrizioneProps) {
  const [form, setForm] = useState(() => precompila(ricerca));
  const [salvando, setSalvando] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const occupato = useRef(false);

  // "COGNOME Nome": la forma usata in tutta l'anagrafica esistente.
  const nomeCompleto = pulisci(`${pulisci(form.cognome).toUpperCase()} ${form.nome}`);
  const invertito = pulisci(`${form.nome} ${form.cognome}`);
  const completo = Boolean(form.cognome.trim() && form.nome.trim());
  const stessoNome = completo
    ? clients.find((c) => chiave(c.nome) === chiave(nomeCompleto) || chiave(c.nome) === chiave(invertito))
    : undefined;
  const tel = chiaveTelefono(form.cellulare);
  const stessoTelefono =
    !stessoNome && tel.length === 9
      ? clients.find((c) => chiaveTelefono(c.cellulare) === tel || chiaveTelefono(c.telefono) === tel)
      : undefined;
  const esistente = stessoNome ?? stessoTelefono;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (occupato.current || !completo || stessoNome) return;
    occupato.current = true;
    setSalvando(true);
    setErrore(null);
    try {
      const res = await fetch("/api/clienti", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome: nomeCompleto,
          cognome: pulisci(form.cognome),
          nomeProprio: pulisci(form.nome),
          cellulare: pulisci(form.cellulare) || null,
          email: form.email.trim() || null,
        }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Iscrizione non riuscita");
      onIscritto(body.client.nome, body.clients);
    } catch (err) {
      setErrore(networkErrorMessage(err));
    } finally {
      occupato.current = false;
      setSalvando(false);
    }
  }

  const campo = (key: keyof typeof form) => ({
    id: `fid-new-${key}`,
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
    autoComplete: "off",
  });

  return (
    <section className="panel fid-card" aria-label="Nuova iscrizione">
      <div className="fid-card-testa">
        <div>
          <h2>Nuova iscrizione</h2>
          <p className="fid-card-info">Il numero di tessera lo assegna il gestionale.</p>
        </div>
        <button className="btn" type="button" onClick={onAnnulla} disabled={salvando}>
          Annulla
        </button>
      </div>

      {errore ? (
        <div className="banner error" role="alert">
          {errore}
        </div>
      ) : null}

      <form onSubmit={handleSubmit}>
        <div className="field-row">
          <div className="field">
            <label htmlFor="fid-new-cognome">Cognome</label>
            <input {...campo("cognome")} required autoFocus autoCapitalize="words" />
          </div>
          <div className="field">
            <label htmlFor="fid-new-nome">Nome</label>
            <input {...campo("nome")} required autoCapitalize="words" />
          </div>
        </div>
        <div className="field">
          <label htmlFor="fid-new-cellulare">Cellulare (facoltativo)</label>
          <input {...campo("cellulare")} type="tel" />
        </div>
        <div className="field">
          <label htmlFor="fid-new-email">Email (facoltativa)</label>
          <input {...campo("email")} type="email" autoCapitalize="none" />
        </div>

        <div aria-live="polite">
          {esistente ? (
            <div className="fid-doppione">
              <span>
                {stessoNome ? (
                  <>
                    <b>{esistente.nome}</b> è già in anagrafica
                    {esistente.fidelity ? ` con la tessera ${esistente.fidelity}` : ", senza tessera"}.
                  </>
                ) : (
                  <>
                    Questo numero è già di <b>{esistente.nome}</b>: controlla che non sia la stessa persona.
                  </>
                )}
              </span>
              <button className="btn" type="button" onClick={() => onEsistente(esistente.nome)}>
                Apri {esistente.nome}
              </button>
            </div>
          ) : null}
        </div>

        <button
          className="btn primary fid-largo"
          type="submit"
          disabled={salvando || !completo || Boolean(stessoNome)}
        >
          {salvando ? "Iscrizione in corso…" : "Iscrivi e assegna tessera"}
        </button>
        <p className="hint">Dopo l&apos;iscrizione puoi stampare il modulo già compilato, da far firmare.</p>
      </form>
    </section>
  );
}
