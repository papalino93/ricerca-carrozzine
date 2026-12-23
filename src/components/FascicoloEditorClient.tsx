"use client";

import "@/app/styles/fascicolo-editor.css";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ClientRecord } from "@/lib/clients";
import type { FascicoloPdfLogEntry } from "@/lib/fascicoli-pdf-log";
import {
  calcolaCompletamento,
  deriveStatoAttivo,
  FASCICOLO_STATO_LABEL,
  SEZIONI_FASCICOLO,
  type FascicoloRecord,
  type SezioneFascicolo,
} from "@/lib/fascicoli-types";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { CorrezioniProvider, useCorrezioni } from "./fascicolo/campi";
import { CAMPI_ANAGRAFICA, SezioneAnagrafica, type PatchAnagrafica, type StatoCliente } from "./fascicolo/SezioneAnagrafica";
import { SezioneAnamnesi, SezioneEsamePiede, SezionePrivacy } from "./fascicolo/SezioniCliniche";
import { SezioneConsegna, SezioneControlli, SezionePrescrizione, SezioneProduzione } from "./fascicolo/SezioniLavoro";
import { StampaMenu, type TipoStampa, type VoceStampa } from "./fascicolo/StampaMenu";
import { useFascicolo, type Salvataggio } from "./fascicolo/useFascicolo";
import { IconAnteprima, IconSalva } from "./ReceptionIcons";
import { Toast } from "./Toast";

interface FascicoloEditorClientProps {
  initialFascicolo: FascicoloRecord;
  initialCliente: ClientRecord;
  statoCliente: StatoCliente;
  /** Numeri commessa già aperti in Amministrazione → Commesse, per
   * l'autocompletamento: la fascicolazione può comunque restare abbinata a un
   * testo libero se la commessa non è (ancora) stata aperta lì. */
  commesse: { numero: string; cliente: string }[];
  operatori: string[];
  /** Stampe interne già registrate, dalla più recente. */
  stampe: FascicoloPdfLogEntry[];
}

type Azione = "salva" | "stampa" | "matricola" | "elimina";

const isSezione = (v: string): v is SezioneFascicolo => SEZIONI_FASCICOLO.some((s) => s.key === v);

const ora = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });
const dataOra = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" });

function testoSalvataggio(s: Salvataggio): { testo: string; tono: string } {
  switch (s.stato) {
    case "salvato":
      return { testo: s.quando ? `Salvato alle ${ora.format(s.quando)}` : "Tutto salvato", tono: "ok" };
    case "modificato":
      return { testo: "Da salvare…", tono: "attesa" };
    case "in_corso":
      return { testo: "Salvataggio…", tono: "attesa" };
    case "errore":
      return { testo: "Non salvato", tono: "errore" };
    case "conflitto":
      return { testo: "Da decidere", tono: "errore" };
  }
}

/** Sezioni toccate da due postazioni insieme, con il nome che si vede a schermo. */
function sezioniInConflitto(campi: string[]): string {
  const nomi = campi.map((campo) => {
    const [primo, sezione, dettaglio] = campo.split(".");
    if (primo !== "contenuto") return "Anagrafica";
    if (sezione === "consensi") return "Privacy e consensi";
    if (dettaglio === "visiteControllo") return "Visite di controllo";
    return SEZIONI_FASCICOLO.find((s) => s.key === sezione)?.label ?? sezione;
  });
  return [...new Set(nomi)].join(", ");
}

export function FascicoloEditorClient({
  initialFascicolo,
  initialCliente,
  statoCliente,
  commesse,
  operatori,
  stampe: stampeIniziali,
}: FascicoloEditorClientProps) {
  const router = useRouter();
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const avvisa = useCallback((messaggio: string) => {
    setToast(messaggio);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    []
  );

  const editor = useFascicolo(initialFascicolo, avvisa);
  const { fascicolo, salvataggio, modifica, salva, accogli, risolviConflitto, segnaEliminata } = editor;
  const correzioni = useCorrezioni();
  const daCorreggere = Object.values(correzioni.correzioni);

  const [tab, setTab] = useState<SezioneFascicolo>("anagrafica");
  // Disabilita i pulsanti mentre un'azione è in corso: un doppio tocco su
  // "Stampa interna" registrerebbe due versioni.
  const [azione, setAzione] = useState<Azione | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  /** Si è provato a salvare con campi da correggere: l'avviso in alto resta
   * finché ce n'è almeno uno, e se ne va da solo appena sono a posto. */
  const [mostraCorrezioni, setMostraCorrezioni] = useState(false);
  const [stampaPronta, setStampaPronta] = useState<string | null>(null);
  const [stampe, setStampe] = useState(stampeIniziali);
  const [confermaElimina, setConfermaElimina] = useState<string | null>(null);

  // ---------- anagrafica cliente (vive in Clienti, non nella fascicolazione) ----------
  const [cliente, setCliente] = useState(initialCliente);
  const [clienteSalvato, setClienteSalvato] = useState(initialCliente);
  const [salvandoCliente, setSalvandoCliente] = useState(false);
  const campiCliente = CAMPI_ANAGRAFICA.filter((k) => cliente[k] !== clienteSalvato[k]);
  const clienteDaSalvare = campiCliente.length > 0;

  async function salvaCliente(): Promise<boolean> {
    if (!clienteDaSalvare) return true;
    setSalvandoCliente(true);
    try {
      // Solo i campi cambiati: gli altri potrebbe averli corretti qualcun
      // altro dalla scheda cliente nel frattempo.
      const patch: PatchAnagrafica = Object.fromEntries(campiCliente.map((k) => [k, cliente[k]]));
      const res = await fetch("/api/clienti", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: initialCliente.nome, azione: "anagrafica", patch }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Salvataggio anagrafica non riuscito");
      const salvato = body.client as ClientRecord;
      setClienteSalvato(salvato);
      // Ciò che si è scritto durante il salvataggio resta, da salvare.
      setCliente((prev) => ({ ...salvato, ...Object.fromEntries(CAMPI_ANAGRAFICA.filter((k) => prev[k] !== cliente[k]).map((k) => [k, prev[k]])) }));
      // Copia del CF sulla fascicolazione, usata dall'Archivio per filtrare.
      if (salvato.codiceFiscale !== fascicolo.clienteCF) modifica((f) => ({ ...f, clienteCF: salvato.codiceFiscale }));
      return true;
    } catch (err) {
      setErrore(`Anagrafica cliente: ${networkErrorMessage(err)}`);
      return false;
    } finally {
      setSalvandoCliente(false);
    }
  }

  /** Salva anagrafica e fascicolazione; true solo se non resta fuori niente. */
  async function salvaTutto(): Promise<boolean> {
    setErrore(null);
    setMostraCorrezioni(false);
    if (daCorreggere.length > 0) {
      setMostraCorrezioni(true);
      return false;
    }
    return (await salvaCliente()) && (await salva());
  }

  // ---------- avviso prima di chiudere ----------
  const inSospeso = salvataggio.stato !== "salvato" || clienteDaSalvare || daCorreggere.length > 0;
  useEffect(() => {
    if (!inSospeso) return;
    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [inSospeso]);

  // ---------- navigazione tra le sezioni ----------
  const pannello = useRef<HTMLDivElement>(null);
  const schede = useRef<HTMLDivElement>(null);

  // La sezione sta nell'indirizzo (#produzione): ricaricando la pagina, o
  // tornando dalla scheda cliente, si riparte da dove si era.
  useEffect(() => {
    function leggi() {
      const h = window.location.hash.slice(1);
      if (isSezione(h)) setTab(h);
    }
    leggi();
    window.addEventListener("hashchange", leggi);
    return () => window.removeEventListener("hashchange", leggi);
  }, []);

  useEffect(() => {
    // Solo in orizzontale, dentro la barra: scrollIntoView muoverebbe la pagina.
    const barra = schede.current;
    const attiva = barra?.querySelector<HTMLElement>("[aria-selected=true]");
    if (barra && attiva) barra.scrollTo({ left: attiva.offsetLeft - (barra.clientWidth - attiva.offsetWidth) / 2 });
  }, [tab]);

  function vaiA(key: SezioneFascicolo) {
    setTab(key);
    window.history.replaceState(null, "", `#${key}`);
    // Si riparte dall'inizio della sezione, ma solo se si era scesi oltre.
    const el = pannello.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
  }

  const tabIndex = SEZIONI_FASCICOLO.findIndex((s) => s.key === tab);
  const sezione = SEZIONI_FASCICOLO[tabIndex];
  const precedente = SEZIONI_FASCICOLO[tabIndex - 1];
  const successiva = SEZIONI_FASCICOLO[tabIndex + 1];

  function onSchedeKeyDown(e: React.KeyboardEvent) {
    const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!passo) return;
    e.preventDefault();
    const n = SEZIONI_FASCICOLO.length;
    const next = SEZIONI_FASCICOLO[(tabIndex + passo + n) % n].key;
    vaiA(next);
    document.getElementById(`fe-scheda-${next}`)?.focus();
  }

  // ---------- azioni ----------
  async function conAzione(nome: Azione, lavoro: () => Promise<void>) {
    if (azione) return;
    setAzione(nome);
    setStampaPronta(null);
    try {
      await lavoro();
    } finally {
      setAzione(null);
    }
  }

  const handleSalva = () =>
    conAzione("salva", async () => {
      if (await salvaTutto()) avvisa("Tutto salvato");
    });

  // Ctrl+S / Cmd+S: il gesto istintivo di chi teme di perdere il lavoro, che
  // altrimenti apre il "salva pagina" del browser.
  const salvaRef = useRef(handleSalva);
  useEffect(() => {
    salvaRef.current = handleSalva;
  });
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void salvaRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  /**
   * Apre un PDF in una nuova scheda. La scheda si apre subito, dentro il
   * tocco, e il PDF ci arriva dopo il salvataggio: aprirla a salvataggio
   * finito la farebbe bloccare come popup da Safari (iPad). Se viene bloccata
   * lo stesso, resta un link da toccare.
   */
  function apriPdf(percorso: string, prima?: () => Promise<void>) {
    const url = `/api/fascicoli/${encodeURIComponent(fascicolo.numero)}/${percorso}`;
    const scheda = window.open("", "_blank");
    if (scheda) {
      scheda.document.title = "Preparazione del PDF";
      scheda.document.body.style.cssText = "font:16px system-ui,sans-serif;padding:40px;color:#17301b;background:#f6f5ee";
      scheda.document.body.textContent = "Sto preparando il documento…";
    }
    return conAzione("stampa", async () => {
      try {
        if (!(await salvaTutto())) {
          scheda?.close();
          return;
        }
        await prima?.();
        if (scheda && !scheda.closed) scheda.location.replace(url);
        else setStampaPronta(url);
      } catch (err) {
        scheda?.close();
        setErrore(networkErrorMessage(err));
      }
    });
  }

  function handleStampa(tipo: TipoStampa) {
    if (azione) return;
    if (tipo === "anteprima") return void apriPdf("documento");
    if (tipo === "cliente") return void apriPdf("stampa-cliente");
    if (tipo === "conformita") return void apriPdf("dichiarazione-conformita");
    if (tipo === "controllo") return void apriPdf("visite-controllo");
    return void apriPdf("documento", async () => {
      const res = await fetch(`/api/fascicoli/${encodeURIComponent(fascicolo.numero)}/documento`, { method: "POST" });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Stampa non riuscita");
      accogli(body.fascicolo);
      setStampe((prev) => [body.stampa, ...prev]);
      const rev = `Registrata la revisione ${body.stampa.versione}`;
      if (body.archiviazione === "non_riuscita") {
        setErrore(`${rev}, ma la copia su Google Drive non è riuscita: salva tu il PDF che si è aperto.`);
      } else {
        avvisa(body.archiviazione === "riuscita" ? `${rev}, copia archiviata su Drive` : rev);
      }
    });
  }

  const handleMatricola = () =>
    conAzione("matricola", async () => {
      try {
        // La matricola si costruisce sull'autorizzazione appena scritta in
        // Prescrizione: prima va salvato tutto.
        if (!(await salvaTutto())) return;
        const res = await fetch(`/api/fascicoli/${encodeURIComponent(fascicolo.numero)}/matricola-asl`, { method: "POST" });
        const body = await readJson(res);
        if (!res.ok) throw new Error(body.error || "Generazione della matricola non riuscita");
        accogli(body.fascicolo);
        avvisa("Matricola ASL pronta");
      } catch (err) {
        setErrore(networkErrorMessage(err));
      }
    });

  const handleElimina = () =>
    conAzione("elimina", async () => {
      try {
        const res = await fetch(`/api/fascicoli/${encodeURIComponent(fascicolo.numero)}`, { method: "DELETE" });
        const body = await readJson(res);
        if (!res.ok) throw new Error(body.error || "Eliminazione non riuscita");
        segnaEliminata();
        router.push("/admin/fascicoli/archivio");
        router.refresh();
      } catch (err) {
        setErrore(networkErrorMessage(err));
      }
    });

  // Unica decisione manuale sullo stato: tutto il resto si ricava dai dati.
  const archiviata = fascicolo.stato === "archiviato";
  const handleArchivia = () => {
    modifica((f) => ({ ...f, stato: archiviata ? deriveStatoAttivo(f) : "archiviato" }));
    avvisa(archiviata ? "Riportata tra le fascicolazioni attive" : "Fascicolazione archiviata");
  };

  // ---------- cosa manca ----------
  const c = fascicolo.contenuto;
  const completamento = calcolaCompletamento(fascicolo);
  const completate = SEZIONI_FASCICOLO.filter((s) => completamento[s.key]).length;
  const manca = (voci: [string, unknown][]) => voci.filter(([, v]) => !v).map(([nome]) => nome);
  const voci: VoceStampa[] = [
    {
      key: "cliente",
      label: "Per il cliente · primo appuntamento",
      sub: "Dati, prezzo, privacy e condizioni da firmare",
      manca: manca([
        ["indirizzo", cliente.indirizzo],
        ["importo", c.prescrizione.importo != null],
        ["consenso privacy", c.consensi.consensoTrattamentoDati],
      ]),
    },
    {
      key: "conformita",
      label: "Per il cliente · consegna plantari",
      sub: `Conformità, istruzioni e garanzia${c.prescrizione.praticaAsl ? ", avvenuta consegna ASL" : ""}`,
      manca: manca([
        ["matricola", c.produzione.matricola],
        ["data di consegna", c.consegna.dataConsegnaPrevista],
      ]),
    },
    {
      key: "controllo",
      label: "Visite di controllo",
      sub: "Riepilogo delle visite registrate",
      manca: manca([["visite", c.consegna.visiteControllo.length > 0]]),
    },
    {
      key: "interna",
      label: "Interna completa, per l'archivio",
      sub: `Tutto, con gli allegati. Registra la revisione ${fascicolo.versione + 1}`,
      manca: manca([
        ["anamnesi", completamento.anamnesi],
        ["esame del piede", completamento.esamePiede],
        ["controllo finale", c.produzione.controlloFinale],
      ]),
    },
    { key: "anteprima", label: "Anteprima interna", sub: "La stessa, solo da guardare: non registra niente", manca: [] },
  ];

  const occupato = azione !== null;
  const stato = testoSalvataggio(salvataggio);

  return (
    <CorrezioniProvider value={correzioni}>
      <div className="wrap wide fe">
        <header className="fe-testata">
          <div>
            <p className="fe-numero">
              {fascicolo.numero}
              {fascicolo.commessa ? ` · Commessa ${fascicolo.commessa}` : ""}
            </p>
            <h1>{fascicolo.clienteNome}</h1>
          </div>
          <div className="fe-testata-stato">
            <span className={`pill fascicolo-${fascicolo.stato}`} title="Si aggiorna da solo in base ai dati compilati">
              {FASCICOLO_STATO_LABEL[fascicolo.stato]}
            </span>
            <button type="button" className="btn" onClick={handleArchivia}>
              {archiviata ? "Riattiva" : "Archivia"}
            </button>
          </div>
        </header>

        <div className="fe-barra">
          <div className="fe-barra-azioni">
            <span className={`fe-salvataggio ${stato.tono}`} role="status">
              <span className="status-dot" />
              {stato.testo}
              {clienteDaSalvare ? <span className="fe-attenzione"> · anagrafica da salvare</span> : null}
            </span>
            <button type="button" className="btn" onClick={handleSalva} disabled={occupato}>
              <span className="btn-icon">
                <IconSalva />
              </span>
              {azione === "salva" ? "Salvo…" : "Salva"}
            </button>
            <button type="button" className="btn fe-solo-largo" onClick={() => handleStampa("anteprima")} disabled={occupato}>
              <span className="btn-icon">
                <IconAnteprima />
              </span>
              Anteprima interna
            </button>
            <StampaMenu voci={voci} occupato={occupato} onStampa={handleStampa} />
          </div>
          <div className="fe-schede" role="tablist" aria-label="Sezioni della fascicolazione" ref={schede} onKeyDown={onSchedeKeyDown}>
            {SEZIONI_FASCICOLO.map((s) => (
              <button
                key={s.key}
                id={`fe-scheda-${s.key}`}
                type="button"
                role="tab"
                aria-selected={tab === s.key}
                aria-controls="fe-pannello"
                tabIndex={tab === s.key ? 0 : -1}
                className={completamento[s.key] ? "fatta" : ""}
                onClick={() => vaiA(s.key)}
              >
                <span className="fe-segno" aria-hidden="true">
                  {completamento[s.key] ? "✓" : ""}
                </span>
                {s.label}
                {completamento[s.key] ? <span className="fe-nascosto"> (compilata)</span> : null}
              </button>
            ))}
          </div>
        </div>

        {salvataggio.stato === "errore" ? (
          <div className="banner error fe-avviso" role="alert">
            <span>
              <b>Le ultime modifiche non sono ancora salvate.</b> {salvataggio.messaggio}
              {salvataggio.riprovaDaSolo ? " Riprovo da solo tra poco: tieni aperta la pagina." : ""}
            </span>
            {salvataggio.sessioneScaduta ? (
              <a className="btn" href="/login" target="_blank" rel="noreferrer">
                Accedi in un&apos;altra scheda
              </a>
            ) : null}
            <button type="button" className="btn" onClick={handleSalva} disabled={occupato}>
              Riprova
            </button>
          </div>
        ) : null}

        {salvataggio.stato === "conflitto" ? (
          <div className="banner error fe-avviso" role="alert">
            <span>
              <b>Un&apos;altra postazione ha cambiato gli stessi campi</b> in: {sezioniInConflitto(salvataggio.campi)}. Quale versione
              tengo? Il resto si salva comunque, di entrambi.
            </span>
            <button type="button" className="btn" onClick={() => risolviConflitto("altrui")}>
              Quella dell&apos;altra
            </button>
            <button type="button" className="btn primary" onClick={() => risolviConflitto("mie")}>
              La mia
            </button>
          </div>
        ) : null}

        {errore ? (
          <div className="banner error fe-avviso" role="alert">
            <span>{errore}</span>
            <button type="button" className="btn" onClick={() => setErrore(null)}>
              Chiudi
            </button>
          </div>
        ) : null}

        {mostraCorrezioni && daCorreggere.length > 0 ? (
          <div className="banner error" role="alert">
            {daCorreggere.map((c) => c.messaggio).join(" ")}
          </div>
        ) : null}

        {stampaPronta ? (
          <div className="banner success fe-avviso" role="status">
            <span>Il documento è pronto, ma il browser ha bloccato la nuova scheda.</span>
            <a className="btn primary" href={stampaPronta} target="_blank" rel="noreferrer" onClick={() => setStampaPronta(null)}>
              Apri il PDF
            </a>
          </div>
        ) : null}

        <div className="fe-pannello" id="fe-pannello" role="tabpanel" aria-labelledby={`fe-scheda-${tab}`} ref={pannello}>
          <div className="fe-sezione-testa">
            <h2>{sezione.label}</h2>
            <p>
              {completamento[tab] ? "Compilata" : `Per segnarla come compilata basta ${sezione.daCompilare}`} · {completate} sezioni su{" "}
              {SEZIONI_FASCICOLO.length}
            </p>
          </div>

          {tab === "anagrafica" ? (
            <SezioneAnagrafica
              editor={editor}
              cliente={cliente}
              statoCliente={statoCliente}
              daSalvare={clienteDaSalvare}
              salvando={salvandoCliente}
              onCliente={(patch) => setCliente((prev) => ({ ...prev, ...patch }))}
              onSalva={async () => {
                setErrore(null);
                if (await salvaCliente()) avvisa("Anagrafica aggiornata");
              }}
              commesse={commesse}
              operatori={operatori}
            />
          ) : null}
          {tab === "privacy" ? <SezionePrivacy editor={editor} /> : null}
          {tab === "anamnesi" ? <SezioneAnamnesi editor={editor} /> : null}
          {tab === "esamePiede" ? <SezioneEsamePiede editor={editor} /> : null}
          {tab === "prescrizione" ? <SezionePrescrizione editor={editor} /> : null}
          {tab === "produzione" ? (
            <SezioneProduzione
              editor={editor}
              operatori={operatori}
              occupato={occupato}
              generandoMatricola={azione === "matricola"}
              onGeneraMatricola={handleMatricola}
              onStampaAllegatoA={() => void apriPdf("processo-produttivo")}
            />
          ) : null}
          {tab === "consegna" ? <SezioneConsegna editor={editor} /> : null}
          {tab === "controlli" ? <SezioneControlli editor={editor} occupato={occupato} onStampa={() => handleStampa("controllo")} /> : null}

          <nav className="fe-passi" aria-label="Sezione precedente e successiva">
            {precedente ? (
              <button type="button" className="btn" onClick={() => vaiA(precedente.key)}>
                ← {precedente.label}
              </button>
            ) : (
              <span />
            )}
            {successiva ? (
              <button type="button" className="btn primary" onClick={() => vaiA(successiva.key)}>
                {successiva.label} →
              </button>
            ) : null}
          </nav>
        </div>

        {stampe.length > 0 ? (
          <details className="fe-stampe">
            <summary>
              Stampe interne registrate ({stampe.length}) · ultima il {dataOra.format(new Date(stampe[0].data))}
            </summary>
            <ul>
              {stampe.map((s) => (
                <li key={`${s.versione}-${s.data}`}>
                  Revisione {s.versione} · {dataOra.format(new Date(s.data))}
                  {s.operatore ? ` · ${s.operatore}` : ""}
                  {s.driveUrl ? (
                    <a href={s.driveUrl} target="_blank" rel="noreferrer" className="fe-link">
                      Apri la copia su Drive
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}

        {/* Isolata dal resto, stesso pattern di DeviceDetailModal: un click qui
            non si annulla, resta lontana dalle azioni normali. */}
        <div className="danger-zone">
          {confermaElimina === null ? (
            <button className="btn danger" type="button" onClick={() => setConfermaElimina("")}>
              Elimina fascicolazione
            </button>
          ) : (
            <form
              className="delete-confirm"
              onSubmit={(e) => {
                e.preventDefault();
                if (confermaElimina.trim().toUpperCase() === fascicolo.numero) void handleElimina();
              }}
            >
              <label className="hint" htmlFor="fe-conferma" style={{ display: "block", margin: "0 0 8px" }}>
                Si cancellano dati e allegati, senza ritorno. Per toglierla solo dagli elenchi attivi usa &quot;Archivia&quot;. Per
                eliminarla scrivi <b>{fascicolo.numero}</b>.
              </label>
              <div className="card-actions">
                <input
                  id="fe-conferma"
                  className="input-inline"
                  value={confermaElimina}
                  onChange={(e) => setConfermaElimina(e.target.value)}
                  autoComplete="off"
                  autoFocus
                  style={{ maxWidth: 200 }}
                />
                <button className="btn" type="button" onClick={() => setConfermaElimina(null)} disabled={occupato}>
                  Annulla
                </button>
                <button
                  className="btn danger"
                  type="submit"
                  disabled={occupato || confermaElimina.trim().toUpperCase() !== fascicolo.numero}
                >
                  {azione === "elimina" ? "Eliminazione…" : "Elimina per sempre"}
                </button>
              </div>
            </form>
          )}
        </div>

        <Toast message={toast} />
      </div>
    </CorrezioniProvider>
  );
}
