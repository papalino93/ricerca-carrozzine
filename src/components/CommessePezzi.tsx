"use client";

import { COMMESSA_STATUS_LABEL, type CommessaRecord } from "@/lib/commesse-types";
import {
  commessaSteps,
  fmtDate,
  fmtGiorniFa,
  giorniFerma,
  hrefStampa,
  hrefTelefono,
  isFerma,
} from "@/lib/commesse-form";

/** Pezzi visivi comuni a CommesseBanco e CommesseClient. */

const STATUS_PILL: Record<CommessaRecord["stato"], string> = {
  in_lavorazione: "noleggiato",
  pronta: "disponibile",
  ritirata: "archiviato",
};

export function StatoCommessa({ commessa: c }: { commessa: CommessaRecord }) {
  return (
    <span className="commesse-stato">
      <span className={`pill ${STATUS_PILL[c.stato]}`}>{COMMESSA_STATUS_LABEL[c.stato]}</span>
      {isFerma(c) ? <span className="pill da_pulire">Ferma da {giorniFerma(c)} giorni</span> : null}
      {c.controlloFinale === "problema" && c.stato !== "ritirata" ? (
        <span className="pill guasto">Da sistemare</span>
      ) : null}
    </span>
  );
}

/** "Avvisata il 03/12/2026 · 20 giorni fa": l'ultima cosa successa. */
export function quandoCommessa(c: CommessaRecord): string {
  if (c.stato === "ritirata") return c.ritirataIl ? `Ritirata il ${fmtDate(c.ritirataIl)}` : "Ritirata";
  const data = (c.stato === "pronta" ? c.prontaIl : null) || c.dataOrdine;
  if (!data) return "";
  const giorni = giorniFerma(c);
  return `${c.stato === "pronta" && c.prontaIl ? "Avvisata" : "Ordinata"} il ${fmtDate(data)}${
    giorni != null ? ` · ${fmtGiorniFa(giorni)}` : ""
  }`;
}

/** Toccandolo da telefono o tablet parte la chiamata: è il gesto che
 * precede "Avvisato cliente". */
export function Telefono({ numero }: { numero: string }) {
  const href = hrefTelefono(numero);
  return href ? (
    <a className="commesse-tel" href={href} aria-label={`Chiama ${numero}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <path d="M6.6 3.5h2.7l1.5 4.2-2 1.5a12 12 0 0 0 6 6l1.5-2 4.2 1.5v2.7a2 2 0 0 1-2.2 2A16.4 16.4 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2Z" />
      </svg>
      {numero}
    </a>
  ) : (
    <span>{numero}</span>
  );
}

export function TappeCommessa({ commessa: c }: { commessa: CommessaRecord }) {
  const date = [c.dataOrdine, c.stato === "in_lavorazione" ? null : c.prontaIl, c.stato === "ritirata" ? c.ritirataIl : null];
  return (
    <ol className="commesse-tappe" aria-label="Avanzamento della commessa">
      {commessaSteps(c.stato).map((s, i) => (
        <li
          key={s.label}
          className={`status-step ${s.className}`}
          aria-current={COMMESSA_STATUS_LABEL[c.stato] === s.label ? "step" : undefined}
        >
          {s.label}
          {date[i] ? <small>{fmtDate(date[i])}</small> : null}
        </li>
      ))}
    </ol>
  );
}

export function LinkStampa({ numero, primary = false }: { numero: string; primary?: boolean }) {
  return (
    <a
      className={`btn ${primary ? "primary" : ""}`}
      href={hrefStampa(numero)}
      target="_blank"
      rel="noreferrer"
      aria-label={`Stampa la scheda n. ${numero}`}
    >
      Stampa scheda
    </a>
  );
}

export interface AppenaCreata {
  numero: string;
  cliente: string;
  giaPresente: boolean;
}

/** Resta a schermo finché non la si chiude: subito dopo aver creato la
 * commessa si stampa la scheda, che il cliente firma per la privacy. */
export function AvvisoCreata({ creata, onChiudi }: { creata: AppenaCreata; onChiudi: () => void }) {
  return (
    <div className="commesse-creata" role="status">
      <p>
        <b>
          Commessa n. {creata.numero} {creata.giaPresente ? "già registrata" : "creata"}
        </b>{" "}
        {creata.giaPresente
          ? `per ${creata.cliente}: era stata salvata un attimo fa, non è stata duplicata.`
          : `per ${creata.cliente}. Stampa la scheda da far firmare al cliente.`}
      </p>
      <div className="commesse-creata-azioni">
        <LinkStampa numero={creata.numero} primary />
        <button type="button" className="btn ghost" onClick={onChiudi}>
          Chiudi
        </button>
      </div>
    </div>
  );
}
