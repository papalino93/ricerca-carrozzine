"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ClientRecord } from "@/lib/clients";
import {
  clientHref,
  clientPhones,
  composeNome,
  findClientIndex,
  foldText,
  phoneDigits,
} from "@/lib/client-names";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { ClientFields, clientFormToPatch, EMPTY_CLIENT_FORM, type ClientForm } from "./ClientFields";

interface ClientCreateFormProps {
  clients: ClientRecord[];
  /** Quello che si stava cercando senza trovarlo: il cognome è già scritto. */
  testoIniziale?: string;
  onCreated: (client: ClientRecord) => void;
  onCancel: () => void;
}

function formIniziale(testo: string): ClientForm {
  const t = testo.trim();
  if (!t) return EMPTY_CLIENT_FORM;
  if (/^[\d\s+./()-]+$/.test(t)) {
    const mobile = phoneDigits(t).startsWith("3");
    return { ...EMPTY_CLIENT_FORM, [mobile ? "cellulare" : "telefono"]: t };
  }
  // Due parole: al banco si cerca quasi sempre "cognome nome", come in elenco.
  const parole = t.split(/\s+/);
  return parole.length === 2
    ? { ...EMPTY_CLIENT_FORM, cognome: parole[0], nomeProprio: parole[1] }
    : { ...EMPTY_CLIENT_FORM, cognome: t };
}

/** Per quale motivo un cliente già in anagrafica somiglia a quello che si sta
 * scrivendo, o null. */
function somiglianza(c: ClientRecord, form: ClientForm): string | null {
  if (form.codiceFiscale.length >= 11 && c.codiceFiscale === form.codiceFiscale) return "stesso codice fiscale";
  const scritte = foldText(`${form.cognome} ${form.nomeProprio}`).split(" ");
  if (form.cognome.trim() && form.nomeProprio.trim()) {
    const sue = new Set(foldText(c.nome).split(" "));
    if (scritte.every((p) => sue.has(p))) return "stesso nome";
  }
  const numeri = [form.cellulare, form.telefono].map(phoneDigits).filter((n) => n.length >= 6);
  if (clientPhones(c).some((t) => numeri.includes(phoneDigits(t)))) return "stesso telefono";
  return null;
}

export function ClientCreateForm({ clients, testoIniziale = "", onCreated, onCancel }: ClientCreateFormProps) {
  const [form, setForm] = useState(() => formIniziale(testoIniziale));
  const [omonimo, setOmonimo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nome = composeNome(form.cognome, form.nomeProprio);
  const giaPresente = findClientIndex(clients, nome) !== -1;
  const simili = useMemo(
    () =>
      clients
        .map((client) => ({ client, motivo: somiglianza(client, form) }))
        .filter((s) => s.motivo)
        .slice(0, 4),
    [clients, form]
  );

  // Noleggi e commesse si collegano al cliente per nome: due persone con lo
  // stesso identico nome si mescolerebbero. L'anno di nascita (o il comune, o
  // un numero) le tiene separate e si riconosce a colpo d'occhio in elenco.
  const nomeDistinto = useMemo(() => {
    if (!giaPresente) return nome;
    const proposte = [form.dataNascita.slice(0, 4), form.localita.trim()].filter(Boolean);
    for (let n = 2; n < 50; n++) proposte.push(String(n));
    const libera = proposte.find((p) => findClientIndex(clients, `${nome} (${p})`) === -1);
    return `${nome} (${libera})`;
  }, [clients, nome, giaPresente, form.dataNascita, form.localita]);

  const nomeFinale = giaPresente && omonimo ? nomeDistinto : nome;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!nome) {
      setError("Scrivi almeno il cognome (o la ragione sociale).");
      return;
    }
    if (giaPresente && !omonimo) {
      setError(`"${nome}" è già in anagrafica: apri la sua scheda, oppure conferma qui sopra che è un'altra persona.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/clienti", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...clientFormToPatch(form), nome: nomeFinale }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Creazione non riuscita");
      onCreated(body.client);
    } catch (err) {
      setError(networkErrorMessage(err));
      setSaving(false);
    }
  }

  return (
    <form className="panel" onSubmit={handleSubmit} aria-labelledby="cli-nuovo-titolo">
      <h2 id="cli-nuovo-titolo">Nuovo cliente</h2>
      <ClientFields form={form} onChange={(campi) => setForm((f) => ({ ...f, ...campi }))} compatto autoFocus />

      {simili.length > 0 ? (
        <div className="cli-simili" role="status">
          <strong>Forse è già in anagrafica</strong>
          <ul>
            {simili.map(({ client, motivo }, i) => (
              <li key={`${client.nome}-${i}`}>
                <Link href={clientHref(client.nome)} prefetch={false}>
                  {client.nome}
                </Link>
                <span>
                  {" "}
                  — {motivo}
                  {clientPhones(client)[0] ? `, tel. ${clientPhones(client)[0]}` : ""}
                </span>
              </li>
            ))}
          </ul>
          {giaPresente ? (
            <label className="cli-check">
              <input type="checkbox" checked={omonimo} onChange={(e) => setOmonimo(e.target.checked)} />
              È un&apos;altra persona con lo stesso nome
            </label>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}

      <p className="hint cli-form-nota">
        {nomeFinale ? (
          <>
            In elenco comparirà come <b>{nomeFinale}</b>.{" "}
          </>
        ) : null}
        La tessera fedeltà viene assegnata da sola.
      </p>
      <div className="card-actions">
        <button className="btn primary" type="submit" disabled={saving}>
          {saving ? "Creazione…" : "Crea cliente"}
        </button>
        <button className="btn ghost" type="button" onClick={onCancel} disabled={saving}>
          Annulla
        </button>
      </div>
    </form>
  );
}
