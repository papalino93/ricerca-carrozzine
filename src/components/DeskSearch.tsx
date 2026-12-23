"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { preparaRicerca, rangoRicerca, somigliaRicerca, type TestoRicerca } from "@/lib/search-match";

/** Una voce cercabile, già ridotta dal server a ciò che serve qui. */
export interface VoceRicerca {
  /** Codice, numero o nome: ciò che identifica la voce. */
  id: string;
  titolo: string;
  sottotitolo: string;
  /** Altro testo su cui cercare, oltre all'identificativo. */
  altro?: string;
  telefoni?: string;
  href: string;
}

export interface GruppoRicerca {
  nome: string;
  voci: VoceRicerca[];
  /** Pagina che elenca tutti i risultati di questo tipo: riceve la ricerca
   * in coda. Assente se quella pagina non accetta una ricerca. */
  tutti?: string;
}

export interface IndiceRicerca {
  gruppi: GruppoRicerca[];
  /** Vero se uno degli archivi non si è potuto leggere: "nessun risultato"
   * non sarebbe una risposta affidabile. */
  parziale: boolean;
}

interface Opzione {
  key: string;
  titolo: string;
  sottotitolo: string;
  href: string;
  altri?: boolean;
}

/** L'indice con i testi già normalizzati, pronto per cercare. */
interface IndicePronto {
  parziale: boolean;
  gruppi: { nome: string; tutti?: string; voci: { v: VoceRicerca; testo: TestoRicerca }[] }[];
}

function prepara(indice: IndiceRicerca): IndicePronto {
  return {
    parziale: indice.parziale,
    gruppi: indice.gruppi.map((g) => ({
      nome: g.nome,
      tutti: g.tutti,
      voci: g.voci.map((v) => ({ v, testo: preparaRicerca(v.id, v.altro, v.telefoni) })),
    })),
  };
}

const MAX_PER_GRUPPO = 4;

/**
 * Ricerca in cima alla home: al banco la prima cosa che si fa è cercare un
 * cliente, un ausilio, una commessa o una fascicolazione. I risultati
 * compaiono mentre si scrive, divisi per tipo, e portano dritti al record.
 *
 * L'indice arriva come promessa e non come dato già pronto: la casella è
 * utilizzabile appena la pagina compare, senza aspettare Google Sheets.
 */
export function DeskSearch({ indice: promessa }: { indice: Promise<IndiceRicerca> }) {
  const router = useRouter();
  const [indice, setIndice] = useState<IndicePronto | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const idBase = useId();

  useEffect(() => {
    let attuale = true;
    promessa.then(
      (v) => attuale && setIndice(prepara(v)),
      // La connessione è caduta mentre la pagina arrivava: meglio un archivio
      // dichiarato incompleto che un "Carico…" senza fine.
      () => attuale && setIndice((prima) => prima ?? { gruppi: [], parziale: true })
    );
    return () => {
      attuale = false;
    };
  }, [promessa]);

  const query = q.trim();
  const { gruppi, simili } = useMemo(() => cerca(indice, query), [indice, query]);
  const opzioni = useMemo(() => gruppi.flatMap((g) => g.opzioni), [gruppi]);
  const scelta = Math.min(highlight, Math.max(opzioni.length - 1, 0));

  // Con un computer davanti si può cominciare a scrivere subito, e "/" (come
  // in molti programmi) riporta qui da qualunque punto della pagina. Su
  // telefono e tablet no: si aprirebbe la tastiera a coprire mezza home.
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (!document.activeElement || document.activeElement === document.body) {
      inputRef.current?.focus({ preventScroll: true });
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onFuori(e: PointerEvent) {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onFuori);
    return () => document.removeEventListener("pointerdown", onFuori);
  }, [open]);

  const showMenu = open && query !== "";

  function evidenzia(i: number) {
    setHighlight(i);
    document.getElementById(`${idBase}-${i}`)?.scrollIntoView({ block: "nearest" });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const o = opzioni[scelta];
    if (query && o) {
      setOpen(false);
      router.push(o.href);
      return;
    }
    // Niente da aprire: si resta qui, con il messaggio che dice perché.
    setOpen(true);
    inputRef.current?.focus();
  }

  return (
    <div
      className="home-search"
      ref={containerRef}
      // Uscendo con Tab il menu si chiude. Quando invece il telefono chiude
      // la tastiera il focus non va da nessuna parte (relatedTarget è null) e
      // il menu deve restare: è il momento in cui si guardano i risultati.
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <form className="desk-search" onSubmit={handleSubmit} role="search">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <line x1="16.5" y1="16.5" x2="21" y2="21" />
        </svg>
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setHighlight(0);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (showMenu) setOpen(false);
              else setQ("");
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              if (!query) return;
              e.preventDefault();
              if (!showMenu) {
                setOpen(true);
                return;
              }
              if (opzioni.length === 0) return;
              const passo = e.key === "ArrowDown" ? 1 : -1;
              evidenzia((scelta + passo + opzioni.length) % opzioni.length);
            }
          }}
          placeholder="Nome, codice o telefono"
          aria-label="Cerca un cliente, un ausilio, una commessa o una fascicolazione"
          role="combobox"
          aria-expanded={showMenu && opzioni.length > 0}
          aria-controls={`${idBase}-menu`}
          aria-autocomplete="list"
          aria-activedescendant={showMenu && opzioni.length > 0 ? `${idBase}-${scelta}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        {q ? (
          <button
            type="button"
            className="home-search-clear"
            aria-label="Cancella la ricerca"
            onClick={() => {
              setQ("");
              setHighlight(0);
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        ) : (
          <kbd className="home-search-kbd" aria-hidden="true">
            /
          </kbd>
        )}
        <button className="btn primary" type="submit">
          Cerca
        </button>
      </form>

      {showMenu ? (
        <div className="home-search-menu">
          {opzioni.length === 0 ? (
            <Vuoto indice={indice} query={query} />
          ) : (
            <>
              {simili ? (
                <p className="home-search-note">Nessun risultato esatto. Forse cercavi:</p>
              ) : null}
              <div role="listbox" id={`${idBase}-menu`} aria-label="Risultati">
                {gruppi.map((g) => (
                  <div key={g.nome} role="group" aria-label={g.nome}>
                    <div className="autocomplete-group-label" aria-hidden="true">
                      {g.nome}
                    </div>
                    {g.opzioni.map((o) => {
                      const i = opzioni.indexOf(o);
                      return (
                        <Link
                          key={o.key}
                          id={`${idBase}-${i}`}
                          href={o.href}
                          prefetch={false}
                          role="option"
                          aria-selected={i === scelta}
                          tabIndex={-1}
                          className={`home-search-option${i === scelta ? " active" : ""}${o.altri ? " altri" : ""}`}
                          // Il clic non deve togliere il focus alla casella.
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseMove={() => setHighlight(i)}
                          onClick={() => setOpen(false)}
                        >
                          <span className="autocomplete-option-label">{o.titolo}</span>
                          {o.sottotitolo ? (
                            <span className="autocomplete-option-sub">{o.sottotitolo}</span>
                          ) : null}
                        </Link>
                      );
                    })}
                  </div>
                ))}
              </div>
              {indice?.parziale ? <NotaParziale /> : null}
            </>
          )}
        </div>
      ) : null}
      <span className="sr-only" role="status">
        {showMenu && indice
          ? opzioni.length === 0
            ? "Nessun risultato"
            : opzioni.length === 1
              ? "1 risultato"
              : `${opzioni.length} risultati`
          : ""}
      </span>
    </div>
  );
}

function cerca(
  indice: IndicePronto | null,
  query: string
): { gruppi: { nome: string; opzioni: Opzione[] }[]; simili: boolean } {
  if (!indice || !query) return { gruppi: [], simili: false };

  let simili = false;
  let trovati = indice.gruppi.map((g) => ({
    g,
    voci: g.voci
      .map(({ v, testo }) => ({ v, rango: rangoRicerca(testo, query) }))
      .filter((x): x is { v: VoceRicerca; rango: number } => x.rango !== null)
      // A pari merito resta l'ordine dell'archivio.
      .sort((a, b) => a.rango - b.rango),
  }));

  // I risultati "simili" servono a perdonare un refuso: se qualcosa contiene
  // davvero ciò che si è scritto, sarebbero solo rumore.
  if (!trovati.some((t) => t.voci.length > 0)) {
    simili = true;
    trovati = indice.gruppi.map((g) => ({
      g,
      voci: g.voci
        .filter(({ testo }) => somigliaRicerca(testo, query))
        .map(({ v }) => ({ v, rango: 0 })),
    }));
  }

  const gruppi = trovati
    .filter(({ voci }) => voci.length > 0)
    .sort((a, b) => a.voci[0].rango - b.voci[0].rango)
    .map(({ g, voci }) => {
      const opzioni: Opzione[] = voci.slice(0, MAX_PER_GRUPPO).map(({ v }, i) => ({
        key: `${v.id}-${i}`,
        titolo: v.titolo,
        sottotitolo: v.sottotitolo,
        href: v.href,
      }));
      const resto = voci.length - opzioni.length;
      if (resto > 0 && g.tutti) {
        opzioni.push({
          key: "altri",
          titolo: resto === 1 ? "Vedi un altro risultato →" : `Vedi altri ${resto} risultati →`,
          sottotitolo: "",
          href: g.tutti + encodeURIComponent(query),
          altri: true,
        });
      }
      return { nome: g.nome, opzioni };
    });

  return { gruppi, simili: simili && gruppi.length > 0 };
}

function Vuoto({ indice, query }: { indice: IndicePronto | null; query: string }) {
  if (!indice) return <p className="home-search-note">Carico gli archivi…</p>;
  return (
    <div className="home-search-empty">
      <p>
        <b>Nessun risultato per «{query}».</b>
      </p>
      {indice.parziale ? (
        <NotaParziale />
      ) : (
        <p>Prova con una sola parola, il codice dell&apos;ausilio o il numero di telefono.</p>
      )}
    </div>
  );
}

function NotaParziale() {
  return (
    <p className="home-search-note warn">
      Google Sheets non ha risposto del tutto: qualche archivio manca da questa ricerca.
    </p>
  );
}
