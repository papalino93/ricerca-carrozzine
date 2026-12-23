"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ClientRecord } from "@/lib/clients";
import { clientHref, clientPhones, findDuplicates, normalizeName, telHref } from "@/lib/client-names";
import { buildClientIndex, searchClients } from "@/lib/client-search";
import { ClientCreateForm } from "./ClientCreateForm";
import { ClientImportPanel } from "./ClientImportPanel";
import { IconChiudi, IconCerca } from "./ReceptionIcons";
import "@/app/styles/clienti.css";

interface ClientsClientProps {
  /** Dove si sta guardando l'anagrafica. Al banco si cerca un cliente, lo
   * si apre e semmai se ne aggiunge uno: l'import CSV e la caccia ai doppioni
   * sono manutenzione del database, si fanno da seduti una volta ogni tanto e
   * qui toglierebbero solo spazio e attenzione. Vivono quindi solo in
   * amministrazione, sugli stessi dati. */
  contesto?: "banco" | "admin";
  clients: ClientRecord[];
  /** Solo codice e cliente dei noleggi in corso: la scheda completa di ogni
   * ausilio (foto comprese) peserebbe parecchi MB per mostrare un codice. */
  noleggi: { codice: string; cliente: string }[];
}

type Filtro = "tutti" | "noleggio" | "doppioni";
type Ordine = "nome" | "recenti" | "punti";

const PAGE_SIZE = 50;

function fmtDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

export function ClientsClient({ clients: initialClients, noleggi, contesto = "admin" }: ClientsClientProps) {
  const router = useRouter();
  const banco = contesto === "banco";
  const [clients, setClients] = useState(initialClients);
  // Dall'indirizzo e non da una prop: tornando indietro da una scheda la
  // ricerca di prima è ancora lì, mentre le prop sarebbero quelle del primo
  // caricamento della pagina.
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [filtro, setFiltro] = useState<Filtro>("tutti");
  const [ordine, setOrdine] = useState<Ordine>("nome");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [creato, setCreato] = useState<ClientRecord | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const deferredQuery = useDeferredValue(query);

  // Pronti a scrivere appena aperta la pagina, ma solo con mouse e tastiera
  // veri: su un telefono si aprirebbe la tastiera coprendo l'elenco.
  useEffect(() => {
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      searchRef.current?.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const url = new URL(window.location.href);
      if ((url.searchParams.get("q") ?? "") === query.trim()) return;
      if (query.trim()) url.searchParams.set("q", query.trim());
      else url.searchParams.delete("q");
      window.history.replaceState(null, "", url);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const noleggiPerCliente = useMemo(() => {
    const mappa = new Map<string, string[]>();
    for (const { codice, cliente } of noleggi) {
      const chiave = normalizeName(cliente);
      mappa.set(chiave, [...(mappa.get(chiave) ?? []), codice]);
    }
    return mappa;
  }, [noleggi]);
  const codiciDi = (c: ClientRecord) => noleggiPerCliente.get(normalizeName(c.nome)) ?? [];

  const ordinati = useMemo(() => {
    const perNome = (a: ClientRecord, b: ClientRecord) => a.nome.localeCompare(b.nome, "it", { sensitivity: "base" });
    return [...clients].sort((a, b) => {
      if (ordine === "recenti") return (b.ultimoNoleggio ?? "").localeCompare(a.ultimoNoleggio ?? "") || perNome(a, b);
      if (ordine === "punti") return b.punti - a.punti || perNome(a, b);
      return perNome(a, b);
    });
  }, [clients, ordine]);

  const indice = useMemo(() => buildClientIndex(ordinati), [ordinati]);
  const doppioni = useMemo(() => (banco ? [] : findDuplicates(clients)), [banco, clients]);
  const { risultati, approssimata } = useMemo(() => searchClients(indice, deferredQuery), [indice, deferredQuery]);

  const conNoleggio = risultati.filter((c) => noleggiPerCliente.has(normalizeName(c.nome)));
  let elenco = risultati;
  if (filtro === "noleggio") elenco = conNoleggio;
  if (filtro === "doppioni") {
    const cercati = new Set(risultati);
    // Nell'ordine di findDuplicates: le copie della stessa persona vicine.
    elenco = doppioni.filter((c) => cercati.has(c));
  }
  const visibili = elenco.slice(0, visibleCount);

  const filtri: { key: Filtro; label: string; n: number }[] = [
    { key: "tutti", label: "Tutti", n: risultati.length },
    { key: "noleggio", label: "Con noleggio in corso", n: conNoleggio.length },
  ];
  if (!banco && doppioni.length > 0) filtri.push({ key: "doppioni", label: "Possibili doppioni", n: doppioni.length });

  function cerca(testo: string) {
    setQuery(testo);
    setVisibleCount(PAGE_SIZE);
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Invio apre il primo risultato, ma solo se quello a schermo corrisponde
    // già a quanto scritto (l'elenco può essere un attimo indietro).
    if (query.trim() && query === deferredQuery && elenco[0]) router.push(clientHref(elenco[0].nome));
  }

  return (
    <div className="wrap wide">
      <header className="page-header with-action">
        <div className="page-header-text">
          <h1>Clienti</h1>
          <p className="sub">
            {clients.length === 1 ? "1 cliente" : `${clients.length.toLocaleString("it-IT")} clienti`} in anagrafica
            {banco ? "" : " · chi noleggia o ordina si aggiunge da solo"}
          </p>
        </div>
        <div className="cli-head-actions">
          {!banco && !importing ? (
            <button
              className="btn"
              type="button"
              onClick={() => {
                setImporting(true);
                setCreating(false);
              }}
            >
              Importa CSV
            </button>
          ) : null}
          {!creating ? (
            <button
              className="btn primary"
              type="button"
              onClick={() => {
                setCreating(true);
                setImporting(false);
                setCreato(null);
              }}
            >
              + Nuovo cliente
            </button>
          ) : null}
        </div>
      </header>

      {creato ? (
        <div className="banner success cli-creato" role="status">
          <span>
            <b>{creato.nome}</b> aggiunto, tessera fedeltà n. {creato.fidelity}.
          </span>
          <Link className="btn" href={clientHref(creato.nome)}>
            Apri la scheda
          </Link>
        </div>
      ) : null}

      {creating ? (
        <ClientCreateForm
          clients={clients}
          testoIniziale={elenco.length === 0 || approssimata ? query : ""}
          onCancel={() => setCreating(false)}
          onCreated={(client) => {
            setClients((prev) => [...prev, client]);
            setCreato(client);
            setCreating(false);
            cerca("");
            setFiltro("tutti");
            window.scrollTo({ top: 0 });
          }}
        />
      ) : null}
      {importing ? (
        <ClientImportPanel onImported={setClients} onClose={() => setImporting(false)} />
      ) : null}

      {/* Mentre si compila un nuovo cliente l'elenco sotto distrae e basta. */}
      {creating ? null : (
        <>
          <div className="panel cli-cerca">
            <form role="search" onSubmit={handleSearchSubmit} className="cli-cerca-campo">
              <span className="cli-cerca-icona" aria-hidden="true">
                <IconCerca />
              </span>
              <input
                ref={searchRef}
                className="searchbox"
                type="text"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                aria-label="Cerca un cliente"
                placeholder="Nome, telefono, codice fiscale…"
                value={query}
                onChange={(e) => cerca(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && query) {
                    e.preventDefault();
                    cerca("");
                  }
                }}
              />
              {query ? (
                <button
                  type="button"
                  className="cli-cerca-svuota"
                  aria-label="Cancella la ricerca"
                  onClick={() => {
                    cerca("");
                    searchRef.current?.focus();
                  }}
                >
                  <IconChiudi />
                </button>
              ) : null}
            </form>
            <div className="cli-filtri">
              <div className="chips" role="group" aria-label="Filtra i clienti">
                {filtri.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    className={`chip ${filtro === f.key ? "active" : ""}`}
                    aria-pressed={filtro === f.key}
                    onClick={() => {
                      setFiltro(f.key);
                      setVisibleCount(PAGE_SIZE);
                    }}
                  >
                    {f.label} <span className="cli-chip-n">{f.n.toLocaleString("it-IT")}</span>
                  </button>
                ))}
              </div>
              <label className="sort-select">
                Ordina per
                <select value={ordine} onChange={(e) => setOrdine(e.target.value as Ordine)}>
                  <option value="nome">Nome</option>
                  <option value="recenti">Ultimo noleggio</option>
                  <option value="punti">Punti</option>
                </select>
              </label>
            </div>
          </div>

          <p className="sr-only" role="status">
            {elenco.length === 1 ? "1 cliente trovato" : `${elenco.length} clienti trovati`}
          </p>

          {approssimata && elenco.length > 0 ? (
            <p className="cli-nota">Nessun cliente scritto proprio così. Ecco i nomi più simili:</p>
          ) : null}
          {filtro === "doppioni" && elenco.length > 0 ? (
            <p className="cli-nota">
              Stesso nome (anche con le parole invertite) o stesso codice fiscale. Apri una delle schede per unirle.
            </p>
          ) : null}

          {elenco.length === 0 ? (
            <div className="panel empty">
              {clients.length === 0 ? (
                <>
                  <b>L&apos;anagrafica è ancora vuota</b>
                  Si riempie da sola con noleggi e commesse, oppure aggiungi il primo cliente.
                </>
              ) : query.trim() ? (
                <>
                  <b>Nessun cliente per «{query.trim()}»</b>
                  {filtro === "tutti" ? "Prova con una parte del cognome o con il telefono." : "Prova a togliere il filtro."}
                  <div className="card-actions cli-centro">
                    {filtro !== "tutti" ? (
                      <button className="btn" type="button" onClick={() => setFiltro("tutti")}>
                        Cerca fra tutti
                      </button>
                    ) : null}
                    {filtro === "tutti" ? (
                      <button
                        className="btn"
                        type="button"
                        onClick={() => {
                          setCreating(true);
                          setImporting(false);
                          window.scrollTo({ top: 0 });
                        }}
                      >
                        + Aggiungi come nuovo cliente
                      </button>
                    ) : null}
                  </div>
                </>
              ) : (
                <>
                  <b>Nessun cliente qui</b>
                  In questo momento nessuno ha un noleggio in corso.
                </>
              )}
            </div>
          ) : (
            <>
              <ul className="cli-lista">
                {visibili.map((c, i) => {
                  const codici = codiciDi(c);
                  const telefoni = clientPhones(c);
                  return (
                    <li key={`${c.nome}-${i}`} className="cli-riga">
                      <div className="cli-riga-nome">
                        {/* Niente prefetch: con 50 schede a schermo sarebbero 50
                            richieste al server a ogni apertura dell'elenco. */}
                        <Link href={clientHref(c.nome)} prefetch={false} className="cli-riga-link">
                          {c.nome}
                        </Link>
                        <span className="cli-tenue">
                          {[c.localita, banco ? null : c.codiceFiscale].filter(Boolean).join(" · ")}
                        </span>
                      </div>
                      <div className="cli-riga-tel">
                        {telefoni.length === 0 ? <span className="cli-tenue">Nessun telefono</span> : null}
                        {telefoni.map((t) => (
                          <a key={t} href={telHref(t)}>
                            {t}
                          </a>
                        ))}
                      </div>
                      <div className="cli-riga-punti">
                        {c.punti > 0 ? (
                          <span>
                            <b>{c.punti.toLocaleString("it-IT")}</b> punti
                          </span>
                        ) : null}
                        <span className="cli-tenue">
                          {ordine === "recenti" && c.ultimoNoleggio
                            ? `Noleggio del ${fmtDate(c.ultimoNoleggio)}`
                            : (c.fidelity ?? "")}
                        </span>
                      </div>
                      <div className="cli-riga-stato">
                        {codici.length > 0 ? (
                          <span className="pill noleggiato">
                            {codici.length <= 2 ? codici.join(" · ") : `${codici.length} noleggi`}
                            <span className="sr-only"> in corso</span>
                          </span>
                        ) : null}
                      </div>
                      <span className="cli-riga-freccia" aria-hidden="true">
                        ›
                      </span>
                    </li>
                  );
                })}
              </ul>
              {elenco.length > visibili.length ? (
                <div className="cli-altri">
                  <button className="btn" type="button" onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}>
                    Mostra altri
                  </button>
                  <span className="cli-tenue">
                    {visibili.length} di {elenco.length.toLocaleString("it-IT")}
                  </span>
                </div>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
