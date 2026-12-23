"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  cercaClienti,
  fmtEuro,
  fmtPunti,
  premioRaggiunto,
  puntiLabel,
  tesseraEsatta,
  toFidelityClient,
  type FidelityClient,
  type FidelityRegole,
} from "@/lib/fidelity-types";
import type { ClientRecord } from "@/lib/clients";
import { FidelityCard } from "./FidelityCard";
import { FidelityIscrizione } from "./FidelityIscrizione";
import "@/app/styles/fidelity.css";

interface FidelityViewProps {
  clients: FidelityClient[] | null;
  regole: FidelityRegole | null;
  testiDaVerificare: boolean;
  /** Le due sezioni operative collegate cambiano indirizzo a seconda di dove
   * si vede questa vista (Operatore banco vs amministrazione), Impostazioni
   * invece vive sempre e solo in amministrazione. */
  commesseHref: string;
  clientiHref: string;
}

type Filtro = "punti" | "premio" | "senza";

/** Quante righe per volta: con l'anagrafica importata sono centinaia. */
const PAGINA = 40;
/** Rientrando sulla pagina dopo almeno questo tempo si rileggono i saldi:
 * nel frattempo una commessa ritirata può averli cambiati. */
const RILEGGI_DOPO_MS = 60_000;

export function FidelityView({
  clients: clientsDalServer,
  regole,
  testiDaVerificare,
  commesseHref,
  clientiHref,
}: FidelityViewProps) {
  const router = useRouter();
  const [base, setBase] = useState(clientsDalServer);
  const [clients, setClients] = useState(clientsDalServer);
  const [rilettura, setRilettura] = useState<"no" | "in_corso" | "da_scartare">("no");
  const [query, setQuery] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("punti");
  const [limite, setLimite] = useState(PAGINA);
  const [scelto, setScelto] = useState<string | null>(null);
  const [iscrivendo, setIscrivendo] = useState(false);
  const [appenaIscritto, setAppenaIscritto] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const asideRef = useRef<HTMLDivElement>(null);
  const ultimaLettura = useRef(0);

  // Dati freschi dal server (router.refresh). Si scartano se nel frattempo
  // da qui è partita una modifica, perché potrebbero essere stati letti
  // prima; e una rilettura fallita non cancella l'elenco già a schermo.
  if (base !== clientsDalServer) {
    setBase(clientsDalServer);
    if (rilettura !== "da_scartare" && clientsDalServer) setClients(clientsDalServer);
    setRilettura("no");
  }

  useEffect(() => {
    ultimaLettura.current = Date.now();
    // Solo dove c'è una tastiera vera: sul telefono aprirebbe subito quella
    // a schermo, coprendo mezza pagina.
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) searchRef.current?.focus();

    function onVisibile() {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - ultimaLettura.current < RILEGGI_DOPO_MS) return;
      ultimaLettura.current = Date.now();
      setRilettura("in_corso");
      router.refresh();
    }
    document.addEventListener("visibilitychange", onVisibile);
    return () => document.removeEventListener("visibilitychange", onVisibile);
  }, [router]);

  function applica(nuovi: ClientRecord[]) {
    setClients(nuovi.map(toFidelityClient));
    setRilettura((r) => (r === "in_corso" ? "da_scartare" : r));
  }

  const elenco = useMemo(() => clients ?? [], [clients]);
  const cercando = query.trim() !== "";

  const gruppi = useMemo(() => {
    const perPunti = (a: FidelityClient, b: FidelityClient) =>
      b.punti - a.punti || a.nome.localeCompare(b.nome, "it");
    const conPunti = elenco.filter((c) => c.punti > 0).sort(perPunti);
    return {
      punti: conPunti,
      premio: conPunti.filter((c) => premioRaggiunto(c.punti, regole)),
      senza: conPunti.filter((c) => !c.fidelity),
    };
  }, [elenco, regole]);

  const ricerca = useMemo(() => cercaClienti(elenco, query), [elenco, query]);
  const righe = cercando ? ricerca.trovati : gruppi[filtro];
  const cliente = scelto ? (elenco.find((c) => c.nome === scelto) ?? null) : null;
  const puntiTotali = useMemo(() => elenco.reduce((sum, c) => sum + c.punti, 0), [elenco]);

  function mostraPannello() {
    // Sul telefono la scheda prende il posto dell'elenco: senza questo si
    // resterebbe a metà pagina, dove era la riga toccata.
    requestAnimationFrame(() => {
      const el = asideRef.current;
      if (!el) return;
      // La barra in alto resta agganciata e sul telefono è alta: si misura,
      // altrimenti nome e saldo finirebbero nascosti lì sotto.
      const barra = document.querySelector<HTMLElement>(".front-bar, .admin-sidebar");
      const altezza = barra && barra.offsetWidth > window.innerWidth * 0.8 ? barra.offsetHeight : 0;
      const top = el.getBoundingClientRect().top - altezza - 12;
      if (top < 0) window.scrollBy({ top });
    });
  }

  function scegli(nome: string, nuovo = false) {
    setScelto(nome);
    setIscrivendo(false);
    setAppenaIscritto(nuovo);
    mostraPannello();
  }

  function chiudi() {
    setScelto(null);
    setIscrivendo(false);
    setQuery("");
    setLimite(PAGINA);
    requestAnimationFrame(() => searchRef.current?.focus());
  }

  function apriIscrizione() {
    setScelto(null);
    setIscrivendo(true);
    mostraPannello();
  }

  function onSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape" && query) {
      e.preventDefault();
      setQuery("");
      return;
    }
    if (!cercando || (e.key !== "Enter" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const [primo, secondo] = ricerca.trovati;
    if (!primo) return;
    // Invio apre da solo soltanto quando non c'è dubbio su chi sia: con più
    // omonimi porta sull'elenco, per non dare i punti alla persona sbagliata.
    const sicuro = !ricerca.simili && (!secondo || (tesseraEsatta(primo, query) && !tesseraEsatta(secondo, query)));
    if (e.key === "Enter" && sicuro) scegli(primo.nome);
    else listRef.current?.querySelector("button")?.focus();
  }

  function onListKeyDown(e: React.KeyboardEvent<HTMLUListElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const bottoni = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
    const i = bottoni.indexOf(document.activeElement as HTMLButtonElement);
    if (i === -1) return;
    e.preventDefault();
    if (e.key === "ArrowUp" && i === 0) searchRef.current?.focus();
    else bottoni[i + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
  }

  if (!clients) {
    return (
      <div className="wrap wide">
        <header className="page-header">
          <h1>Fidelity</h1>
        </header>
        <div className="panel">
          <div className="empty" role="alert">
            <b>Non riesco a leggere i clienti</b>
            Il foglio Google non ha risposto. I punti sono al sicuro: riprova tra qualche secondo.
            <div className="fid-empty-actions">
              <button className="btn primary" type="button" onClick={() => router.refresh()}>
                Riprova
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const filtri: { key: Filtro; label: string }[] = [
    { key: "punti", label: "Con punti" },
    ...(regole && regole.sogliaPremioPunti > 0
      ? [{ key: "premio" as const, label: "Premio raggiunto" }]
      : []),
    { key: "senza", label: "Senza tessera" },
  ];
  const vuoto: Record<Filtro, string> = {
    punti: "Nessun cliente ha ancora accumulato punti.",
    premio: "Nessun cliente ha ancora raggiunto il premio.",
    senza: "Tutti i clienti con punti hanno la tessera.",
  };
  const pannelloAperto = Boolean(cliente) || iscrivendo;

  return (
    <div className="wrap wide">
      <header className="page-header with-action">
        <div className="page-header-text">
          <h1>Fidelity</h1>
          <p className="sub">
            {puntiLabel(puntiTotali)} in circolazione · {fmtPunti(gruppi.punti.length)}{" "}
            {gruppi.punti.length === 1 ? "cliente" : "clienti"} con un saldo
          </p>
        </div>
        <div className="fid-head-actions">
          <a className="btn" href="/api/documento-fidelity" target="_blank" rel="noreferrer">
            Modulo vuoto (PDF)
          </a>
          <button className="btn primary" type="button" onClick={apriIscrizione}>
            + Nuova iscrizione
          </button>
        </div>
      </header>

      {regole ? null : (
        <div className="banner error" role="alert">
          Non riesco a leggere le regole punti dal foglio Google: ricarica la pagina prima di accreditare una
          spesa.
        </div>
      )}

      <div className={`fid-layout ${pannelloAperto ? "aperto" : ""}`}>
        <section className="panel fid-elenco" aria-label="Clienti Fidelity">
          <label className="sr-only" htmlFor="fid-cerca">
            Cerca un cliente
          </label>
          <input
            id="fid-cerca"
            ref={searchRef}
            className="searchbox fid-cerca"
            type="search"
            placeholder="Nome, tessera o telefono…"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimite(PAGINA);
            }}
            onKeyDown={onSearchKeyDown}
          />

          {cercando && righe.length === 0 ? null : cercando ? (
            <p className="fid-conta" role="status">
              {ricerca.simili
                ? "Nessun nome uguale: forse cercavi"
                : `${fmtPunti(righe.length)} ${righe.length === 1 ? "cliente trovato" : "clienti trovati"}`}
            </p>
          ) : (
            <div className="chips fid-filtri" role="group" aria-label="Filtra l'elenco">
              {filtri.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`chip ${filtro === f.key ? "active" : ""}`}
                  aria-pressed={filtro === f.key}
                  onClick={() => {
                    setFiltro(f.key);
                    setLimite(PAGINA);
                  }}
                >
                  {f.label} <span className="fid-chip-n">{fmtPunti(gruppi[f.key].length)}</span>
                </button>
              ))}
            </div>
          )}

          {righe.length === 0 ? (
            <div className="empty fid-vuoto" role="status">
              {cercando ? (
                <>
                  <b>Nessun cliente per “{query.trim()}”</b>
                  Controlla come è scritto, oppure iscrivilo adesso.
                  <div className="fid-empty-actions">
                    <button className="btn primary" type="button" onClick={apriIscrizione}>
                      Iscrivi un nuovo cliente
                    </button>
                  </div>
                </>
              ) : (
                vuoto[filtro]
              )}
            </div>
          ) : (
            <ul className="fid-righe" ref={listRef} onKeyDown={onListKeyDown}>
              {righe.slice(0, limite).map((c, i) => {
                const premio = premioRaggiunto(c.punti, regole);
                const telefono = c.cellulare || c.telefono;
                return (
                  // L'indice nella chiave: due righe del foglio scritte a
                  // mano possono avere lo stesso identico nome.
                  <li key={`${c.nome}-${i}`}>
                    <button
                      type="button"
                      className={`fid-riga ${c.nome === scelto ? "scelta" : ""}`}
                      aria-current={c.nome === scelto ? "true" : undefined}
                      onClick={() => scegli(c.nome)}
                    >
                      <span className="fid-riga-chi">
                        <span className="fid-riga-nome">{c.nome}</span>
                        <span className="fid-riga-info">
                          {c.fidelity ?? "Senza tessera"}
                          {telefono ? ` · ${telefono}` : ""}
                        </span>
                      </span>
                      {premio ? <span className="fid-premio-tag">Premio</span> : null}
                      <span className="fid-riga-punti">
                        {fmtPunti(c.punti)}
                        <span className="sr-only"> punti</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {righe.length > limite ? (
            <button className="btn fid-altri" type="button" onClick={() => setLimite((n) => n + PAGINA)}>
              Mostra altri ({fmtPunti(righe.length - limite)})
            </button>
          ) : null}
        </section>

        <div className="fid-lato" ref={asideRef}>
          {iscrivendo ? (
            <FidelityIscrizione
              clients={elenco}
              ricerca={ricerca.trovati.length === 0 ? query : ""}
              onIscritto={(nome, nuovi) => {
                applica(nuovi);
                scegli(nome, true);
              }}
              onEsistente={(nome) => scegli(nome)}
              onAnnulla={chiudi}
            />
          ) : cliente ? (
            <FidelityCard
              key={cliente.nome}
              cliente={cliente}
              regole={regole}
              appenaIscritto={appenaIscritto}
              onAggiornati={applica}
              onChiudi={chiudi}
            />
          ) : null}

          <section className="panel fid-regole">
            <h2>Come funziona</h2>
            {regole ? (
              <dl>
                <div>
                  <dt>Si accumula</dt>
                  <dd>
                    {fmtPunti(regole.puntiPerEuro)} {regole.puntiPerEuro === 1 ? "punto" : "punti"} per ogni euro
                    speso
                  </dd>
                </div>
                {regole.sogliaPremioPunti > 0 ? (
                  <div>
                    <dt>Premio</dt>
                    <dd>
                      {puntiLabel(regole.sogliaPremioPunti)} = {fmtEuro(regole.sogliaPremioEuro)}
                    </dd>
                  </div>
                ) : null}
              </dl>
            ) : null}
            <p className="hint">
              Le <Link href={commesseHref}>commesse</Link> accreditano i punti da sole quando passano a
              “Ritirata” con un saldo pagato: qui si aggiungono solo le altre vendite.
            </p>
            {testiDaVerificare ? (
              <p className="note">
                Il modulo di adesione contiene ancora testi provvisori da far verificare prima di darlo ai
                clienti.
              </p>
            ) : null}
            <p className="fid-link">
              <Link href="/admin/impostazioni">Cambia regole e testi in Impostazioni</Link>
              <Link href={clientiHref}>Apri l&apos;anagrafica clienti</Link>
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
