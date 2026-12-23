"use client";

import { useEffect, useId, useRef, useState } from "react";

export interface AutocompleteOption {
  value: string;
  /** Seconda riga, più chiara (es. telefono, cliente della commessa). */
  sublabel?: string | null;
}

interface AutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  options: AutocompleteOption[];
  /** Chiamato solo quando l'utente sceglie un suggerimento (click o Invio),
   * non a ogni battitura: è il punto giusto per azioni come precompilare
   * il telefono di un cliente già noto. */
  onSelect?: (option: AutocompleteOption) => void;
  placeholder?: string;
  autoFocus?: boolean;
  id?: string;
  maxSuggestions?: number;
  disabled?: boolean;
  /** Nome del campo per i lettori di schermo, dove non c'è una <label>
   * collegata tramite id. */
  ariaLabel?: string;
}

/** "Niccolò" e "niccolo" sono lo stesso nome per chi scrive di fretta. */
function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

/** Tutte le parole scritte, in qualunque ordine: in anagrafica c'è "Rossi
 * Mario", ma al banco si digita altrettanto spesso "mario rossi". */
function matches(option: AutocompleteOption, words: string[]): boolean {
  const haystack = normalize(`${option.value} ${option.sublabel ?? ""}`);
  return words.every((word) => haystack.includes(word));
}

/**
 * Sostituisce <input list> + <datalist>: il popup nativo del browser non si
 * può stilare (colori, bordi, posizione decide tutto il browser) e finiva
 * per stonare col resto dell'app, oltre ad aprirsi in punti imprevedibili
 * dello schermo. Qui il menu è un elemento normale, posizionato subito
 * sotto il campo, con lo stesso linguaggio visivo del resto dell'app.
 */
export function AutocompleteInput({
  value,
  onChange,
  options,
  onSelect,
  placeholder,
  autoFocus,
  id,
  maxSuggestions = 8,
  disabled,
  ariaLabel,
}: AutocompleteInputProps) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const words = normalize(value).split(/\s+/).filter(Boolean);
  // Calcolati solo a menu aperto: l'anagrafica può avere migliaia di voci e
  // il campo si ridisegna a ogni tasto premuto in tutto il modulo.
  const suggestions =
    open && !disabled && words.length > 0
      ? options.filter((o) => matches(o, words)).slice(0, maxSuggestions)
      : [];

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  function selectOption(o: AutocompleteOption) {
    onChange(o.value);
    onSelect?.(o);
    setOpen(false);
  }

  const showMenu = suggestions.length > 0;
  // L'elenco può accorciarsi (dati aggiornati) mentre si sta scorrendo.
  const current = Math.min(highlight, suggestions.length - 1);

  // Con le frecce la voce evidenziata può uscire dalla parte visibile.
  useEffect(() => {
    if (!showMenu) return;
    document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [showMenu, current, listId]);

  return (
    <div className="autocomplete" ref={containerRef}>
      <input
        id={id}
        value={value}
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={showMenu}
        aria-controls={showMenu ? listId : undefined}
        aria-activedescendant={showMenu ? `${listId}-${current}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHighlight(0);
        }}
        onFocus={() => setOpen(true)}
        // Chiude il menu anche uscendo con Tab, non solo cliccando fuori
        // (l'ascoltatore su document sotto reagisce solo al mouse): il
        // click su un suggerimento non arriva qui perché onMouseDown lo
        // previene già (vedi sotto), quindi non c'è conflitto con la
        // selezione.
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (!showMenu) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlight(Math.min(current + 1, suggestions.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlight(Math.max(current - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            selectOption(suggestions[current]);
          } else if (e.key === "Escape") {
            // preventDefault: dentro una finestra Esc chiude solo il menu,
            // non l'intera scheda con quello che si sta scrivendo (vedi
            // useModalA11y).
            e.preventDefault();
            setOpen(false);
          }
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
        disabled={disabled}
      />
      {showMenu ? (
        <ul className="autocomplete-menu" id={listId} role="listbox" aria-label="Suggerimenti">
          {suggestions.map((o, i) => (
            // L'indice nella chiave: due omonimi hanno lo stesso "value".
            <li key={`${i}-${o.value}`} role="presentation">
              <button
                type="button"
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === current}
                tabIndex={-1}
                className={`autocomplete-option ${i === current ? "active" : ""}`}
                // onMouseDown, non onClick: previene il blur dell'input (che
                // chiuderebbe il menu) PRIMA che il click venga registrato.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => selectOption(o)}
                onMouseEnter={() => setHighlight(i)}
              >
                <span className="autocomplete-option-label">{o.value}</span>
                {o.sublabel ? <span className="autocomplete-option-sub">{o.sublabel}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
