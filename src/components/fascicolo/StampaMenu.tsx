"use client";

import { useEffect, useId, useRef, useState } from "react";
import { IconStampa } from "../ReceptionIcons";

export type TipoStampa = "anteprima" | "interna" | "cliente" | "conformita" | "controllo";

export interface VoceStampa {
  key: TipoStampa;
  label: string;
  sub: string;
  /** Dati che su questa stampa uscirebbero vuoti: solo un promemoria. */
  manca: string[];
}

export function StampaMenu({ voci, occupato, onStampa }: { voci: VoceStampa[]; occupato: boolean; onStampa: (t: TipoStampa) => void }) {
  const [aperto, setAperto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const bottone = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!aperto) return;
    ref.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    function onPointer(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) setAperto(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [aperto]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (!aperto) return;
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const vai = (n: number) => {
      e.preventDefault();
      items[(n + items.length) % items.length]?.focus();
    };
    if (e.key === "ArrowDown") vai(i + 1);
    else if (e.key === "ArrowUp") vai(i - 1);
    else if (e.key === "Home") vai(0);
    else if (e.key === "End") vai(items.length - 1);
    else if (e.key === "Tab") setAperto(false);
    else if (e.key === "Escape") {
      e.preventDefault();
      setAperto(false);
      bottone.current?.focus();
    }
  }

  return (
    <div className="fe-stampa" ref={ref} onKeyDown={onKeyDown}>
      <button
        ref={bottone}
        type="button"
        className="btn primary"
        aria-haspopup="menu"
        aria-expanded={aperto}
        aria-controls={id}
        disabled={occupato}
        onClick={() => setAperto((v) => !v)}
      >
        <span className="btn-icon">
          <IconStampa />
        </span>
        Stampa
      </button>
      {aperto ? (
        <div className="fe-stampa-menu" id={id} role="menu" aria-label="Stampe">
          {voci.map((v) => (
            <button
              key={v.key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setAperto(false);
                bottone.current?.focus();
                onStampa(v.key);
              }}
            >
              <strong>{v.label}</strong>
              <span>{v.sub}</span>
              {v.manca.length > 0 ? <span className="fe-attenzione">Ancora vuoti: {v.manca.join(", ")}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
