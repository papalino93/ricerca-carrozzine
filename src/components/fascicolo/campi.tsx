"use client";

// Campi di modulo condivisi dalle sezioni dell'editor. Ogni campo è legato
// alla sua etichetta (toccarla porta il cursore dentro, i lettori di schermo
// la leggono) e i gruppi di scelte dicono cosa sono e cosa è selezionato.

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { addDaysIso, todayIso } from "@/lib/dates";
import { dataPlausibile, LIMITI_NUMERICI } from "@/lib/fascicoli-validazione";
import { parseNumero } from "@/lib/importo";

// ---------- valori non ancora validi ----------

interface DaCorreggere {
  /** Testo rimasto nel campo, così cambiando sezione e tornando c'è ancora. */
  testo: string;
  messaggio: string;
}

const CorrezioniContext = createContext<{
  correzioni: Record<string, DaCorreggere>;
  segna: (campo: string, valore: DaCorreggere | null) => void;
} | null>(null);

/** Tiene l'elenco dei campi scritti ma non accettabili (es. altezza "16"): non
 * si salvano, ma nemmeno spariscono in silenzio. */
export function useCorrezioni() {
  const [correzioni, setCorrezioni] = useState<Record<string, DaCorreggere>>({});
  const segna = useCallback((campo: string, valore: DaCorreggere | null) => {
    setCorrezioni((prev) => {
      if (!valore && !(campo in prev)) return prev;
      const next = { ...prev };
      if (valore) next[campo] = valore;
      else delete next[campo];
      return next;
    });
  }, []);
  return useMemo(() => ({ correzioni, segna }), [correzioni, segna]);
}

export const CorrezioniProvider = CorrezioniContext.Provider;

function useCorrezione(campo: string) {
  const ctx = useContext(CorrezioniContext);
  if (!ctx) throw new Error("I campi della fascicolazione vanno usati dentro CorrezioniProvider");
  const { correzioni, segna } = ctx;
  return [correzioni[campo] ?? null, useCallback((v: DaCorreggere | null) => segna(campo, v), [campo, segna])] as const;
}

// ---------- contenitori ----------

export function Campo({
  id,
  label,
  largo,
  nota,
  errore,
  children,
}: {
  id: string;
  label: string;
  largo?: boolean;
  nota?: React.ReactNode;
  errore?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className={`field fe-campo ${largo ? "largo" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {errore ? (
        <p className="fe-errore" id={`${id}-errore`} role="alert">
          {errore}
        </p>
      ) : null}
      {nota ? <div className="hint">{nota}</div> : null}
    </div>
  );
}

export function Gruppo({ titolo, children, azioni }: { titolo: string; children: React.ReactNode; azioni?: React.ReactNode }) {
  const id = useId();
  return (
    <section className="fe-gruppo" aria-labelledby={id}>
      <div className="fe-gruppo-testa">
        <h3 id={id}>{titolo}</h3>
        {azioni}
      </div>
      {children}
    </section>
  );
}

// ---------- testo ----------

interface TestoProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  largo?: boolean;
  nota?: React.ReactNode;
}

export function CampoTesto({ label, value, onChange, largo, nota, ...input }: TestoProps) {
  const id = useId();
  return (
    <Campo id={id} label={label} largo={largo} nota={nota}>
      <input id={id} autoComplete="off" {...input} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} />
    </Campo>
  );
}

export function CampoNote({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  placeholder?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  // Cresce con il testo: una nota lunga si rilegge senza scorrere dentro una
  // finestrella di due righe.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <Campo id={id} label={label} largo>
      <textarea
        id={id}
        ref={ref}
        rows={2}
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value || null)}
      />
    </Campo>
  );
}

// ---------- numeri ----------

export function CampoNumero({
  campo,
  label,
  value,
  onChange,
  unita,
  euro,
}: {
  campo: keyof typeof LIMITI_NUMERICI;
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  unita?: string;
  euro?: boolean;
}) {
  const id = useId();
  const [correzione, segna] = useCorrezione(campo);
  // Testo libero mentre si scrive: con type="number" la virgola italiana a
  // volte non passa, e la rotella del mouse cambia il valore da sola.
  const [testo, setTesto] = useState<string | null>(null);
  const { min, max } = LIMITI_NUMERICI[campo];
  const formattato = value == null ? "" : euro ? value.toFixed(2).replace(".", ",") : String(value).replace(".", ",");

  function handleChange(nuovo: string) {
    setTesto(nuovo);
    const n = parseNumero(nuovo);
    if (!nuovo.trim()) {
      segna(null);
      onChange(null);
    } else if (n == null || n < min || n > max) {
      const limiti = `tra ${min.toLocaleString("it-IT")} e ${max.toLocaleString("it-IT")} ${euro ? "€" : (unita ?? "")}`;
      segna({ testo: nuovo, messaggio: `${label.replace(/ \(.*/, "")}: scrivi un numero ${limiti}.` });
    } else {
      segna(null);
      onChange(euro ? Math.round(n * 100) / 100 : n);
    }
  }

  // L'errore si mostra uscendo dal campo: scrivendo "164" si passa per "1" e
  // "16", che da soli non sono sbagli.
  const errore = testo == null ? correzione?.messaggio : null;
  return (
    <Campo id={id} label={unita ? `${label} (${unita})` : label} errore={errore}>
      <div className={euro ? "field-euro" : undefined}>
        {euro ? <span className="field-euro-sign">€</span> : null}
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={testo ?? correzione?.testo ?? formattato}
          aria-invalid={Boolean(errore)}
          aria-describedby={errore ? `${id}-errore` : undefined}
          onFocus={() => setTesto(correzione?.testo ?? formattato)}
          onChange={(e) => handleChange(e.target.value)}
          onBlur={() => setTesto(null)}
        />
      </div>
    </Campo>
  );
}

// ---------- date ----------

/** Due mesi dopo, lo stesso giorno (o l'ultimo del mese, se è più corto). */
export function piuMesiIso(iso: string, mesi: number): string {
  const [a, m, g] = iso.split("-").map(Number);
  const ultimoGiorno = new Date(Date.UTC(a, m - 1 + mesi + 1, 0));
  return addDaysIso(ultimoGiorno.toISOString().slice(0, 10), Math.min(g, ultimoGiorno.getUTCDate()) - ultimoGiorno.getUTCDate());
}

export function CampoData({
  label,
  value,
  onChange,
  suggerimento,
  nota,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  /** Scelta rapida accanto al campo quando è vuoto; se manca, "Oggi". null per nessuna. */
  suggerimento?: { testo: string; data: string } | null;
  nota?: React.ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [correzione, segna] = useCorrezione(id);
  const rapido = suggerimento === undefined ? { testo: "Oggi", data: todayIso() } : suggerimento;

  // Non controllato da React: il browser compone la data un pezzo alla volta
  // e, mentre è incompleta, il suo valore è vuoto — riscriverglielo sotto le
  // dita cancellerebbe quello che si sta digitando.
  useEffect(() => {
    const el = ref.current;
    if (el && document.activeElement !== el && el.value !== (value ?? "") && !el.validity.badInput) el.value = value ?? "";
  }, [value]);

  // La correzione riguarda ciò che si vede nel campo: se il campo sparisce
  // (cambio sezione) resta valida l'ultima data accettata.
  useEffect(() => () => segna(null), [segna]);

  function controlla(el: HTMLInputElement) {
    if (el.validity.badInput) segna({ testo: "", messaggio: `${label}: data incompleta, controlla giorno, mese e anno.` });
    else if (el.value && !dataPlausibile(el.value)) segna({ testo: "", messaggio: `${label}: controlla l'anno.` });
    else segna(null);
  }

  return (
    <Campo id={id} label={label} errore={correzione?.messaggio} nota={nota}>
      <div className="fe-data">
        <input
          id={id}
          ref={ref}
          type="date"
          defaultValue={value ?? ""}
          aria-invalid={Boolean(correzione)}
          aria-describedby={correzione ? `${id}-errore` : undefined}
          onChange={(e) => {
            const el = e.target;
            // Digitando l'anno il browser passa per 0002, 0020, 0202: si
            // aspetta una data sensata prima di salvarla e ricopiarla altrove.
            if (el.validity.badInput) return;
            if (el.value && !dataPlausibile(el.value)) return;
            segna(null);
            onChange(el.value || null);
          }}
          onBlur={(e) => controlla(e.target)}
        />
        {!value && !correzione && rapido ? (
          <button
            type="button"
            className="fe-rapido"
            aria-label={`${label}: ${rapido.testo}`}
            onClick={() => {
              if (ref.current) ref.current.value = rapido.data;
              onChange(rapido.data);
            }}
          >
            {rapido.testo}
          </button>
        ) : null}
      </div>
    </Campo>
  );
}

// ---------- scelte ----------

export function Scelta<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: { key: T; label: string }[];
  onChange: (v: T | null) => void;
}) {
  const id = useId();
  return (
    <div className="fe-scelta" role="group" aria-labelledby={id}>
      <span className="fe-label" id={id}>
        {label}
      </span>
      <div className="fe-opzioni">
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            className="fe-opzione"
            aria-pressed={value === o.key}
            // Un secondo tocco toglie la scelta: serve per correggere un errore.
            onClick={() => onChange(value === o.key ? null : o.key)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const DITA = [1, 2, 3, 4, 5];

export function SceltaDita({ label, value, onChange }: { label: string; value: number[]; onChange: (n: number, attivo: boolean) => void }) {
  const id = useId();
  return (
    <div className="fe-scelta" role="group" aria-labelledby={id}>
      <span className="fe-label" id={id}>
        {label}
      </span>
      <div className="fe-opzioni">
        {DITA.map((n) => (
          <button
            key={n}
            type="button"
            className="fe-opzione dito"
            aria-pressed={value.includes(n)}
            onClick={() => onChange(n, !value.includes(n))}
          >
            {n}°
          </button>
        ))}
      </div>
    </div>
  );
}

/** Più caselle sotto lo stesso titolo (es. Tallone: talalgie, spina). */
export function SceltaMultipla({
  label,
  options,
}: {
  label: string;
  options: { label: string; checked: boolean; onChange: (v: boolean) => void }[];
}) {
  const id = useId();
  return (
    <div className="fe-scelta" role="group" aria-labelledby={id}>
      <span className="fe-label" id={id}>
        {label}
      </span>
      <div className="fe-opzioni">
        {options.map((o) => (
          <button key={o.label} type="button" className="fe-opzione" aria-pressed={o.checked} onClick={() => o.onChange(!o.checked)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Spunta({ checked, label, onChange }: { checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label className="fe-spunta">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
