"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ClientRecord } from "@/lib/clients";
import {
  fmtEuro,
  fmtPunti,
  premioRaggiunto,
  puntiLabel,
  puntiPerSpesa,
  type FidelityClient,
  type FidelityRegole,
} from "@/lib/fidelity-types";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { parseNumero } from "@/lib/importo";
import { useConfirm } from "./ConfirmDialog";

interface FidelityCardProps {
  cliente: FidelityClient;
  regole: FidelityRegole | null;
  appenaIscritto: boolean;
  onAggiornati: (clients: ClientRecord[]) => void;
  onChiudi: () => void;
}

interface Esito {
  tipo: "ok" | "errore";
  testo: string;
  /** Movimento contrario, per rimediare subito a una cifra sbagliata. */
  annulla?: number;
}

/** Sul telefono mettere il fuoco in un campo apre la tastiera a schermo, che
 * copre mezza scheda: lo si fa solo dove si lavora con mouse e tastiera. */
function conTastiera(): boolean {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

export function FidelityCard({ cliente, regole, appenaIscritto, onAggiornati, onChiudi }: FidelityCardProps) {
  const confirmAction = useConfirm();
  const [spesa, setSpesa] = useState("");
  const [aMano, setAMano] = useState("");
  const [salvando, setSalvando] = useState(false);
  // Oltre allo stato: due clic nello stesso istante leggono entrambi
  // `salvando` ancora falso, e i punti verrebbero accreditati due volte.
  const occupato = useRef(false);
  const spesaRef = useRef<HTMLInputElement>(null);
  const [esito, setEsito] = useState<Esito | null>(
    appenaIscritto && cliente.fidelity
      ? { tipo: "ok", testo: `Iscrizione fatta: scrivi ${cliente.fidelity} sulla tessera.` }
      : null
  );

  useEffect(() => {
    if (conTastiera()) spesaRef.current?.focus();
  }, []);

  const calcolaSpesa = Boolean(regole && regole.puntiPerEuro > 0);
  const euro = parseNumero(spesa);
  const puntiSpesa = regole && euro != null && euro > 0 ? puntiPerSpesa(euro, regole.puntiPerEuro) : 0;
  const spesaNonValida = spesa.trim() !== "" && (euro == null || euro <= 0);

  const nMano = parseNumero(aMano);
  const manoValida = nMano != null && Number.isInteger(nMano) && nMano > 0;
  const troppi = manoValida && nMano > cliente.punti;

  const soglia = regole?.sogliaPremioPunti ?? 0;
  const premio = premioRaggiunto(cliente.punti, regole);
  const mancano = Math.max(0, soglia - cliente.punti);

  async function invia(corpo: object, errore: string) {
    const res = await fetch("/api/clienti", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nome: cliente.nome, ...corpo }),
    });
    const body = await readJson(res);
    if (!res.ok) throw new Error(body.error || errore);
    onAggiornati(body.clients);
    return body;
  }

  async function esegui(azione: () => Promise<Esito>) {
    if (occupato.current) return;
    occupato.current = true;
    setSalvando(true);
    setEsito(null);
    try {
      setEsito(await azione());
    } catch (err) {
      setEsito({ tipo: "errore", testo: networkErrorMessage(err) });
    } finally {
      occupato.current = false;
      setSalvando(false);
      // "Annulla" e "Usa il premio" possono sparire dopo l'uso: senza questo
      // la tastiera resterebbe su niente e si dovrebbe ripartire dal mouse.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && conTastiera()) spesaRef.current?.focus();
      });
    }
  }

  function muoviPunti(delta: number, annullamento = false) {
    const prima = cliente.punti;
    return esegui(async () => {
      const body = await invia({ delta }, "Aggiornamento punti non riuscito");
      const dopo = (body.clients as ClientRecord[]).find((c) => c.nome === cliente.nome)?.punti;
      setSpesa("");
      setAMano("");
      if (dopo == null) return { tipo: "ok", testo: "Punti aggiornati." };
      const saldo = `Saldo: ${puntiLabel(dopo)}.`;
      if (annullamento) return { tipo: "ok", testo: `Movimento annullato. ${saldo}` };
      const fatto = `${delta > 0 ? "Aggiunti" : "Tolti"} ${puntiLabel(Math.abs(delta))}.`;
      // Il saldo a schermo era vecchio (commessa ritirata o collega su un
      // altro computer): si dice, e niente "Annulla", che non riporterebbe
      // con certezza al valore di partenza.
      if (dopo !== prima + delta) {
        return { tipo: "ok", testo: `${fatto} Il saldo era cambiato nel frattempo. ${saldo}` };
      }
      return { tipo: "ok", testo: `${fatto} ${saldo}`, annulla: -delta };
    });
  }

  function assegnaTessera() {
    return esegui(async () => {
      const body = await invia({ azione: "tessera" }, "Assegnazione tessera non riuscita");
      return { tipo: "ok", testo: `Tessera assegnata: scrivi ${body.client.fidelity} sulla tessera.` };
    });
  }

  async function usaPremio() {
    if (!regole) return;
    const ok = await confirmAction({
      title: "Il cliente usa il premio?",
      description: `Tolgo ${puntiLabel(soglia)} a ${cliente.nome}: il saldo passa da ${fmtPunti(cliente.punti)} a ${fmtPunti(cliente.punti - soglia)}. Lo sconto di ${fmtEuro(regole.sogliaPremioEuro)} va applicato a mano sulla vendita.`,
      confirmLabel: `Togli ${puntiLabel(soglia)}`,
    });
    if (ok) await muoviPunti(-soglia);
  }

  return (
    <section
      className="panel fid-card"
      aria-label={`Scheda Fidelity di ${cliente.nome}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !salvando) onChiudi();
      }}
    >
      <div className="fid-card-testa">
        <div>
          <h2>{cliente.nome}</h2>
          <p className="fid-card-info">
            {cliente.fidelity ? `Tessera ${cliente.fidelity}` : "Senza tessera"}
            {cliente.cellulare || cliente.telefono ? ` · ${cliente.cellulare || cliente.telefono}` : ""}
          </p>
        </div>
        <button className="btn" type="button" onClick={onChiudi} disabled={salvando}>
          Cambia cliente
        </button>
      </div>

      <div className={`fid-saldo ${premio ? "premio" : ""}`}>
        <p className="fid-saldo-n">
          <b>{fmtPunti(cliente.punti)}</b> {cliente.punti === 1 ? "punto" : "punti"}
        </p>
        {soglia > 0 ? (
          <>
            <div className="fid-barra" aria-hidden="true">
              <span style={{ width: `${Math.min(100, (cliente.punti / soglia) * 100)}%` }} />
            </div>
            <p className="fid-saldo-testo">
              {premio
                ? `Premio raggiunto: ${fmtEuro(regole!.sogliaPremioEuro)}`
                : `${mancano === 1 ? "Manca" : "Mancano"} ${puntiLabel(mancano)} al premio da ${fmtEuro(regole!.sogliaPremioEuro)}`}
            </p>
          </>
        ) : null}
        {premio ? (
          <button className="btn fid-usa" type="button" onClick={usaPremio} disabled={salvando}>
            Usa il premio (−{puntiLabel(soglia)})
          </button>
        ) : null}
      </div>

      <div aria-live="polite">
        {esito ? (
          <div className={`banner fid-esito ${esito.tipo === "ok" ? "success" : "error"}`}>
            <span>{esito.testo}</span>
            {esito.annulla ? (
              <button
                className="fid-annulla"
                type="button"
                disabled={salvando}
                onClick={() => muoviPunti(esito.annulla!, true)}
              >
                Annulla
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {calcolaSpesa ? (
        <form
          className="fid-spesa"
          onSubmit={(e) => {
            e.preventDefault();
            if (puntiSpesa > 0) void muoviPunti(puntiSpesa);
          }}
        >
          <div className="field">
            <label htmlFor="fid-spesa">Quanto ha speso?</label>
            <div className="field-euro">
              <span className="field-euro-sign">€</span>
              <input
                id="fid-spesa"
                ref={spesaRef}
                inputMode="decimal"
                autoComplete="off"
                placeholder="es. 37,50"
                value={spesa}
                onChange={(e) => setSpesa(e.target.value)}
                aria-invalid={spesaNonValida}
                aria-describedby="fid-spesa-aiuto"
              />
            </div>
          </div>
          <button className="btn primary" type="submit" disabled={salvando || puntiSpesa <= 0}>
            {salvando ? "Salvataggio…" : puntiSpesa > 0 ? `Accredita ${puntiLabel(puntiSpesa)}` : "Accredita punti"}
          </button>
          <p className={`hint ${spesaNonValida ? "fid-avviso" : ""}`} id="fid-spesa-aiuto">
            {spesaNonValida
              ? "Scrivi un importo, per esempio 37,50."
              : euro != null && euro > 0 && puntiSpesa === 0
                ? "Importo troppo basso per un punto."
                : "Non per le commesse: i loro punti si accreditano da soli al ritiro."}
          </p>
        </form>
      ) : null}

      <details className="fid-mano" open={!calcolaSpesa || undefined}>
        <summary>Correggi i punti a mano</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manoValida) void muoviPunti(nMano);
          }}
        >
          <label className="sr-only" htmlFor="fid-mano">
            Quanti punti
          </label>
          <input
            id="fid-mano"
            className="input-inline"
            inputMode="numeric"
            autoComplete="off"
            placeholder="Quanti punti"
            value={aMano}
            onChange={(e) => setAMano(e.target.value)}
            aria-describedby="fid-mano-aiuto"
          />
          <button className="btn" type="submit" disabled={salvando || !manoValida}>
            + Aggiungi
          </button>
          <button
            className="btn"
            type="button"
            disabled={salvando || !manoValida || troppi}
            onClick={() => manoValida && void muoviPunti(-nMano)}
          >
            − Togli
          </button>
        </form>
        <p className={`hint ${(aMano.trim() && !manoValida) || troppi ? "fid-avviso" : ""}`} id="fid-mano-aiuto">
          {aMano.trim() && !manoValida
            ? "Scrivi un numero intero di punti."
            : troppi
              ? `Se ne possono togliere al massimo ${fmtPunti(cliente.punti)}.`
              : "Per rimediare a un errore o registrare una vendita vecchia."}
        </p>
      </details>

      <div className="fid-card-azioni">
        {cliente.fidelity ? (
          <a
            className="btn"
            href={`/api/documento-fidelity?tessera=${encodeURIComponent(cliente.fidelity)}`}
            target="_blank"
            rel="noreferrer"
          >
            Modulo compilato (PDF)
          </a>
        ) : (
          <button className="btn primary" type="button" onClick={assegnaTessera} disabled={salvando}>
            Assegna tessera
          </button>
        )}
        <Link className="btn ghost" href={`/clienti/${encodeURIComponent(cliente.nome)}`}>
          Scheda cliente →
        </Link>
      </div>
    </section>
  );
}
