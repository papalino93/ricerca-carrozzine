"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { CapitoloGuida, VoceGuida } from "@/lib/guida";

const piega = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’`]/g, "'")
    .toLowerCase();

const testoDi = (c: CapitoloGuida, v: VoceGuida) =>
  piega([c.titolo, v.titolo, v.testo, ...(v.passi ?? []), v.nota].filter(Boolean).join(" "));

export function GuidaClient({ capitoli }: { capitoli: CapitoloGuida[] }) {
  const [query, setQuery] = useState("");
  const elenco = useRef<HTMLDivElement>(null);

  // /guida#privacy (o un capitolo dell'indice) porta alla voce già aperta.
  useEffect(() => {
    function apri() {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const voce = id ? document.getElementById(id) : null;
      if (voce instanceof HTMLDetailsElement) {
        voce.open = true;
        voce.scrollIntoView({ block: "start" });
      }
    }
    apri();
    window.addEventListener("hashchange", apri);
    return () => window.removeEventListener("hashchange", apri);
  }, []);

  // Su carta le voci chiuse uscirebbero come soli titoli.
  useEffect(() => {
    let chiuse: HTMLDetailsElement[] = [];
    const prima = () => {
      chiuse = [...(elenco.current?.querySelectorAll<HTMLDetailsElement>("details:not([open])") ?? [])];
      chiuse.forEach((d) => (d.open = true));
    };
    const dopo = () => chiuse.forEach((d) => (d.open = false));
    window.addEventListener("beforeprint", prima);
    window.addEventListener("afterprint", dopo);
    return () => {
      window.removeEventListener("beforeprint", prima);
      window.removeEventListener("afterprint", dopo);
    };
  }, []);

  const parole = useMemo(() => piega(query).split(/\s+/).filter(Boolean), [query]);
  const visibili = useMemo(
    () =>
      capitoli
        .map((c) => ({ ...c, voci: c.voci.filter((v) => parole.every((p) => testoDi(c, v).includes(p))) }))
        .filter((c) => c.voci.length > 0),
    [capitoli, parole]
  );
  const trovate = visibili.reduce((n, c) => n + c.voci.length, 0);

  return (
    <div className="guida" ref={elenco}>
      <div className="guida-cerca">
        <label className="sr-only" htmlFor="guida-cerca">
          Cerca nella guida
        </label>
        <input
          id="guida-cerca"
          className="searchbox"
          type="search"
          placeholder="Cerca, per esempio: privacy, prolungare, password"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <p className="sr-only" role="status">
          {parole.length ? `${trovate} ${trovate === 1 ? "risposta" : "risposte"}` : ""}
        </p>
      </div>

      {parole.length === 0 ? (
        <nav className="guida-indice" aria-label="Argomenti della guida">
          {capitoli.map((c) => (
            <a key={c.id} href={`#${c.id}`}>
              {c.titolo}
            </a>
          ))}
        </nav>
      ) : null}

      {visibili.map((c) => (
        <section key={c.id} id={c.id} className="guida-capitolo" aria-labelledby={`${c.id}-titolo`}>
          <h2 id={`${c.id}-titolo`}>{c.titolo}</h2>
          {c.voci.map((v) => (
            <details key={v.id} id={v.id}>
              <summary>{v.titolo}</summary>
              <div className="guida-corpo">
                {v.testo ? <p>{v.testo}</p> : null}
                {v.passi ? (
                  <ol>
                    {v.passi.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ol>
                ) : null}
                {v.nota ? <p className="guida-nota">{v.nota}</p> : null}
                {v.link ? (
                  <Link className="btn" href={v.link.href} prefetch={false}>
                    {v.link.label}
                  </Link>
                ) : null}
              </div>
            </details>
          ))}
        </section>
      ))}

      {trovate === 0 ? (
        <div className="guida-vuota">
          <p>Nessuna risposta per “{query.trim()}”. Prova con una parola sola.</p>
          <button type="button" className="btn" onClick={() => setQuery("")}>
            Mostra tutta la guida
          </button>
        </div>
      ) : null}
    </div>
  );
}
