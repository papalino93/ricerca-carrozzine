"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeName } from "@/lib/client-names";
import "@/app/styles/noleggi.css";

interface Valori {
  indirizzo: string;
  cap: string;
  localita: string;
}

const VUOTO: Valori = { indirizzo: "", cap: "", localita: "" };
const uguali = (a: Valori, b: Valori) =>
  a.indirizzo === b.indirizzo && a.cap === b.cap && a.localita === b.localita;

/**
 * Indirizzo del cliente nei due moduli di noleggio. Quando il cliente è in
 * anagrafica si riempie da solo; quello che l'operatore ha scritto a mano
 * non viene mai sostituito.
 */
export function useIndirizzoCliente(clienti: { nome: string }[], iniziale = "") {
  const [valori, setValori] = useState<Valori>(VUOTO);
  const [suggeriti, setSuggeriti] = useState<Valori>(VUOTO);
  const attuali = useRef({ valori, suggeriti });
  useEffect(() => {
    attuali.current = { valori, suggeriti };
  });
  const ultimo = useRef("");

  const proponi = useCallback((nuovi: Valori) => {
    const { valori: v, suggeriti: s } = attuali.current;
    if (!uguali(v, s)) return;
    setValori(nuovi);
    setSuggeriti(nuovi);
  }, []);

  /** Da chiamare quando il nome è completo: scelto dall'elenco o uscendo dal campo. */
  const cerca = useCallback(
    async (nome: string) => {
      const chiave = normalizeName(nome);
      if (chiave === ultimo.current) return;
      ultimo.current = chiave;
      if (!clienti.some((c) => normalizeName(c.nome) === chiave)) {
        proponi(VUOTO);
        return;
      }
      try {
        const res = await fetch(`/api/clienti/indirizzo?nome=${encodeURIComponent(nome.trim())}`);
        if (!res.ok) return;
        const { indirizzo, cap, localita } = await res.json();
        // Nel frattempo può essere stato scelto un altro cliente.
        if (ultimo.current === chiave) proponi({ indirizzo, cap, localita });
      } catch {
        // Solo un aiuto alla scrittura: il campo resta da compilare a mano.
      }
    },
    [clienti, proponi]
  );

  useEffect(() => {
    if (iniziale) void cerca(iniziale);
  }, [iniziale, cerca]);

  return { valori, setValori, cerca, modificato: !uguali(valori, suggeriti) };
}

export function CampiIndirizzo({
  id,
  valori,
  onChange,
  disabled,
}: {
  id: string;
  valori: Valori;
  onChange: (v: Valori) => void;
  disabled?: boolean;
}) {
  const campo = (chiave: keyof Valori, label: string, max: number, altro?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div className="field">
      <label htmlFor={`${id}-${chiave}`}>{label}</label>
      <input
        id={`${id}-${chiave}`}
        value={valori[chiave]}
        onChange={(e) => onChange({ ...valori, [chiave]: e.target.value })}
        maxLength={max}
        autoComplete="off"
        disabled={disabled}
        {...altro}
      />
    </div>
  );
  return (
    <div className="nol-indirizzo">
      {campo("indirizzo", "Indirizzo", 200, { placeholder: "Via e numero civico" })}
      {campo("cap", "CAP", 10, { inputMode: "numeric" })}
      {campo("localita", "Città", 100)}
    </div>
  );
}
