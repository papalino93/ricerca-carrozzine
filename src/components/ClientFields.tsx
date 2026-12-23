"use client";

import { useId } from "react";
import {
  CODICE_FISCALE_LUNGHEZZA,
  codiceFiscaleAvviso,
  dataNascitaAvviso,
  dataNascitaDaCodiceFiscale,
  pulisciCodiceFiscale,
} from "@/lib/codice-fiscale";
import { todayIso } from "@/lib/dates";

export interface ClientForm {
  cognome: string;
  nomeProprio: string;
  cellulare: string;
  telefono: string;
  email: string;
  codiceFiscale: string;
  dataNascita: string;
  luogoNascita: string;
  indirizzo: string;
  cap: string;
  localita: string;
  provincia: string;
}

export const EMPTY_CLIENT_FORM: ClientForm = {
  cognome: "",
  nomeProprio: "",
  cellulare: "",
  telefono: "",
  email: "",
  codiceFiscale: "",
  dataNascita: "",
  luogoNascita: "",
  indirizzo: "",
  cap: "",
  localita: "",
  provincia: "",
};

interface CampoProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  avviso?: React.ReactNode;
  classe?: string;
}

/** Campo con etichetta collegata (toccarla porta nel campo) e avviso sotto. */
export function Campo({ label, value, onChange, avviso, classe, ...input }: CampoProps) {
  const id = useId();
  return (
    <div className={`field ${classe ?? ""}`}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        // Sono i dati di un'altra persona: il browser non deve proporre
        // quelli di chi sta al banco, né ricordarsi quelli dei clienti.
        autoComplete="off"
        aria-describedby={avviso ? `${id}-avviso` : undefined}
        {...input}
      />
      {avviso ? (
        <div className="cli-avviso" id={`${id}-avviso`}>
          {avviso}
        </div>
      ) : null}
    </div>
  );
}

interface ClientFieldsProps {
  form: ClientForm;
  onChange: (campi: Partial<ClientForm>) => void;
  /** Nella creazione veloce al banco i dati meno urgenti stanno ripiegati. */
  compatto?: boolean;
  autoFocus?: boolean;
}

export function ClientFields({ form, onChange, compatto, autoFocus }: ClientFieldsProps) {
  const oggi = todayIso();
  const dataDaCf = form.dataNascita ? null : dataNascitaDaCodiceFiscale(form.codiceFiscale, oggi);

  const secondari = (
    <div className="form-grid">
      <Campo
        label="Data di nascita"
        type="date"
        min="1900-01-01"
        max={oggi}
        value={form.dataNascita}
        onChange={(v) => onChange({ dataNascita: v })}
        avviso={
          dataDaCf ? (
            <button type="button" className="cli-link" onClick={() => onChange({ dataNascita: dataDaCf })}>
              Usa {dataDaCf.split("-").reverse().join("/")} (dal codice fiscale)
            </button>
          ) : (
            dataNascitaAvviso(form.codiceFiscale, form.dataNascita, oggi)
          )
        }
      />
      <Campo label="Luogo di nascita" value={form.luogoNascita} onChange={(v) => onChange({ luogoNascita: v })} />
      <Campo
        classe="cli-larga"
        label="Indirizzo"
        value={form.indirizzo}
        onChange={(v) => onChange({ indirizzo: v })}
        placeholder="Via e numero civico"
      />
      <Campo label="Comune" value={form.localita} onChange={(v) => onChange({ localita: v })} />
      <div className="cli-coppia">
        <Campo label="CAP" inputMode="numeric" value={form.cap} onChange={(v) => onChange({ cap: v })} />
        <Campo label="Provincia" value={form.provincia} onChange={(v) => onChange({ provincia: v })} placeholder="FI" />
      </div>
      <Campo
        classe="cli-larga"
        label="Email"
        type="email"
        value={form.email}
        onChange={(v) => onChange({ email: v })}
      />
    </div>
  );

  return (
    <>
      <div className="form-grid">
        <Campo
          label="Cognome o ragione sociale"
          value={form.cognome}
          onChange={(v) => onChange({ cognome: v })}
          autoFocus={autoFocus}
        />
        <Campo label="Nome" value={form.nomeProprio} onChange={(v) => onChange({ nomeProprio: v })} />
        <Campo
          label="Cellulare"
          type="tel"
          value={form.cellulare}
          onChange={(v) => onChange({ cellulare: v })}
        />
        <Campo label="Telefono fisso" type="tel" value={form.telefono} onChange={(v) => onChange({ telefono: v })} />
        <Campo
          classe="cli-larga"
          label="Codice fiscale"
          value={form.codiceFiscale}
          onChange={(v) => onChange({ codiceFiscale: pulisciCodiceFiscale(v).slice(0, CODICE_FISCALE_LUNGHEZZA) })}
          autoCapitalize="characters"
          spellCheck={false}
          avviso={codiceFiscaleAvviso(form.codiceFiscale)}
        />
      </div>
      {compatto ? (
        <details className="cli-altri-dati">
          <summary>Aggiungi nascita, indirizzo ed email</summary>
          {secondari}
        </details>
      ) : (
        secondari
      )}
    </>
  );
}

/** Corpo della richiesta: i campi vuoti diventano null, così cancellare un
 * valore nella scheda lo cancella davvero. */
export function clientFormToPatch(form: ClientForm): Record<keyof ClientForm, string | null> {
  return Object.fromEntries(
    Object.entries(form).map(([k, v]) => [k, v.trim() || null])
  ) as Record<keyof ClientForm, string | null>;
}
