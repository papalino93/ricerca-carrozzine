"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { FileNonLeggibile, leggiFile, MAX_BYTE_FILE, type Foglio } from "@/app/admin/importa-noleggi/leggi-file";
import { STATUS_OPTIONS, type DeviceStatus } from "@/lib/device-types";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import {
  abbinaColonne,
  CAMPI,
  estraiRighe,
  fmtDataIt,
  leggiUnita,
  MAX_BYTE_RICHIESTA,
  MAX_RIGHE,
  OPZIONI_VUOTE,
  reportCsv,
  trovaIntestazione,
  type CampoImport,
  type Cella,
  type MappaColonne,
  type OpzioniImport,
  type Piano,
  type RigaImport,
  type RigaPiano,
  type UnitaFile,
} from "@/lib/noleggi-import";
import { useConfirm } from "./ConfirmDialog";

type Filtro = "decidere" | "nuovo" | "modificato" | "invariato" | "errore" | "ignorata";

const FILTRI: { key: Filtro; label: string; spiega: string }[] = [
  { key: "decidere", label: "Da decidere", spiega: "Qui il gestionale sembra più aggiornato del file. Restano escluse finché non le spunti tu." },
  { key: "errore", label: "Errori", spiega: "Queste righe non verranno scritte. Correggile nel file e ricaricalo, oppure sistemale a mano dal Magazzino." },
  { key: "modificato", label: "Da aggiornare", spiega: "Ausili già nel gestionale: per ognuno vedi com'è adesso e come diventerà. Togli la spunta a quelli da non toccare." },
  { key: "nuovo", label: "Nuovi", spiega: "Codici che nel gestionale non esistono: verranno aggiunti al magazzino. Controlla che non siano errori di battitura." },
  { key: "invariato", label: "Già a posto", spiega: "Il gestionale riporta già le stesse informazioni." },
  { key: "ignorata", label: "Non usate", spiega: "Righe del file che non servono: noleggi già finiti, doppioni identici, intestazioni ripetute." },
];

const PER_PAGINA = 100;
const PASSI = ["Scegli il file", "Controlla le colonne", "Anteprima", "Fatto"];

const letteraColonna = (i: number): string => (i >= 26 ? letteraColonna(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
const mostra = (c: Cella | undefined) => (c?.t === "d" ? fmtDataIt(c.v) : (c?.v ?? ""));
const scrivibile = (r: RigaPiano) => r.esito === "nuovo" || r.esito === "modificato" || r.storico;
const filtroDi = (r: RigaPiano): Filtro => (r.prudenza && scrivibile(r) ? "decidere" : r.esito);

interface Fatto {
  piano: Piano;
  aggiornati: number;
  eventi: number;
  storicoFallito: string | null;
  verificato: boolean;
  quando: string;
}

export function ImportaNoleggiClient() {
  const confirmAction = useConfirm();
  const inputRef = useRef<HTMLInputElement>(null);
  const titoloRef = useRef<HTMLHeadingElement>(null);
  const [passo, setPasso] = useState(0);
  const [errore, setErrore] = useState<string | null>(null);
  const [lavoro, setLavoro] = useState<null | "lettura" | "anteprima" | "scrittura">(null);
  const [trascina, setTrascina] = useState(false);

  const [nomeFile, setNomeFile] = useState("");
  const [fogli, setFogli] = useState<Foglio[]>([]);
  const [foglio, setFoglio] = useState(0);
  const [intestazione, setIntestazione] = useState(0);
  const [mappa, setMappa] = useState<MappaColonne>({});
  const [opzioni, setOpzioni] = useState<OpzioniImport>(OPZIONI_VUOTE);

  const [righeFile, setRigheFile] = useState<RigaImport[]>([]);
  const [piano, setPiano] = useState<Piano | null>(null);
  const [impronta, setImpronta] = useState("");
  // Il server ricalcola tutto da sé: scelte di significato (stati, categorie…)
  // che cambiano il risultato vanno richieste come nuova anteprima.
  const [daRicalcolare, setDaRicalcolare] = useState(false);
  const [escluse, setEscluse] = useState<Set<number>>(new Set());
  const [daVerificare, setDaVerificare] = useState<Set<string>>(new Set());
  const [filtro, setFiltro] = useState<Filtro>("modificato");
  const [quante, setQuante] = useState(PER_PAGINA);
  const [fatto, setFatto] = useState<Fatto | null>(null);

  const righe = useMemo(() => fogli[foglio]?.righe ?? [], [fogli, foglio]);

  function vaiA(n: number) {
    setPasso(n);
    setErrore(null);
    // Il contenuto cambia tutto insieme: si riparte dall'alto, anche con lo screen reader.
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0 });
      titoloRef.current?.focus({ preventScroll: true });
    });
  }

  function impostaIntestazione(righeFoglio: Cella[][], riga: number) {
    const m = abbinaColonne(righeFoglio, riga);
    setIntestazione(riga);
    setMappa(m);
    // "Tariffa giornaliera", "Canone settimanale": l'unità è nel titolo della colonna.
    const col = Object.keys(m).find((c) => m[Number(c)] === "tariffa");
    setOpzioni({ ...OPZIONI_VUOTE, unitaPredefinita: col ? leggiUnita(righeFoglio[riga]?.[Number(col)]?.v ?? "") : null });
  }

  function scegliFoglio(tutti: Foglio[], i: number) {
    setFoglio(i);
    const r = tutti[i].righe;
    const trovata = trovaIntestazione(r);
    impostaIntestazione(r, trovata >= 0 ? trovata : Math.max(0, r.findIndex((x) => x.filter((c) => c?.v).length >= 2)));
  }

  async function apri(file: File | undefined) {
    if (!file || lavoro) return;
    setErrore(null);
    if (file.size > MAX_BYTE_FILE) {
      setErrore("Il file è troppo grande (massimo 10 MB): forse contiene immagini. Copia solo la tabella in un file nuovo.");
      return;
    }
    setLavoro("lettura");
    try {
      const letti = await leggiFile(file.name, await file.arrayBuffer());
      setNomeFile(file.name);
      setFogli(letti);
      setPiano(null);
      setFatto(null);
      // Il foglio con più colonne riconosciute, non per forza il primo.
      const punti = letti.map((f) => {
        const i = trovaIntestazione(f.righe);
        return i < 0 ? 0 : Object.keys(abbinaColonne(f.righe, i)).length;
      });
      scegliFoglio(letti, punti.indexOf(Math.max(...punti)));
      vaiA(1);
    } catch (err) {
      setErrore(err instanceof FileNonLeggibile ? err.message : "Non riesco a leggere questo file. Prova a riaprirlo con Excel e a salvarlo di nuovo come .xlsx.");
    } finally {
      setLavoro(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function chiama(corpo: Record<string, unknown>): Promise<{ ok: boolean; status: number; body: Record<string, unknown> }> {
    const res = await fetch("/api/noleggi/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    return { ok: res.ok, status: res.status, body: await readJson(res) };
  }

  /** Ritorna un messaggio di errore, o null se è andata bene. `conserva`: tiene le spunte già messe. */
  async function calcolaAnteprima(righeDaUsare: RigaImport[], opz: OpzioniImport, conserva: boolean): Promise<string | null> {
    try {
      const { ok, body } = await chiama({ azione: "anteprima", righe: righeDaUsare, opzioni: opz });
      if (!ok) return String(body.error ?? "Anteprima non riuscita");
      const nuovo = body.piano as Piano;
      const prudenti = nuovo.righe.filter((r) => filtroDi(r) === "decidere").map((r) => r.riga);
      const gia = new Set((conserva ? piano : null)?.righe.filter((r) => filtroDi(r) === "decidere").map((r) => r.riga));
      setEscluse((prima) => new Set([...(conserva ? prima : []), ...prudenti.filter((r) => !gia.has(r))]));
      const mancano = new Set(nuovo.mancanti.map((m) => m.codice));
      setDaVerificare((prima) => new Set(conserva ? [...prima].filter((c) => mancano.has(c)) : []));
      setPiano(nuovo);
      setImpronta(body.impronta as string);
      setDaRicalcolare(false);
      setQuante(PER_PAGINA);
      setFiltro((f) =>
        conserva && nuovo.righe.some((r) => filtroDi(r) === f) ? f : (FILTRI.find((x) => nuovo.righe.some((r) => filtroDi(r) === x.key))?.key ?? "modificato")
      );
      return null;
    } catch (err) {
      return networkErrorMessage(err);
    }
  }

  async function vaiAnteprima() {
    const estratte = estraiRighe(righe, intestazione, mappa);
    if (estratte.length === 0) return setErrore("Sotto la riga dei titoli non ci sono dati: controlla di aver scelto la riga giusta.");
    if (estratte.length > MAX_RIGHE) return setErrore(`Il foglio ha ${estratte.length} righe: se ne possono caricare al massimo ${MAX_RIGHE} per volta.`);
    if (new Blob([JSON.stringify(estratte)]).size > MAX_BYTE_RICHIESTA - 100_000)
      return setErrore("Il foglio contiene troppi dati per un solo caricamento: dividilo in due file.");
    setErrore(null);
    setLavoro("anteprima");
    const problema = await calcolaAnteprima(estratte, opzioni, false);
    setLavoro(null);
    if (problema) return setErrore(problema);
    setRigheFile(estratte);
    vaiA(2);
  }

  async function ricalcola() {
    setErrore(null);
    setLavoro("anteprima");
    setErrore(await calcolaAnteprima(righeFile, opzioni, true));
    setLavoro(null);
  }

  function cambiaOpzioni(o: Partial<OpzioniImport>) {
    setOpzioni((prima) => ({ ...prima, ...o }));
    setDaRicalcolare(true);
  }

  const conteggi = useMemo(() => {
    const n: Record<Filtro, number> = { decidere: 0, nuovo: 0, modificato: 0, invariato: 0, errore: 0, ignorata: 0 };
    let aggiunti = 0;
    let aggiornati = 0;
    let rientri = 0;
    let storico = 0;
    for (const r of piano?.righe ?? []) {
      n[filtroDi(r)]++;
      if (escluse.has(r.riga)) continue;
      if (r.esito === "nuovo") aggiunti++;
      if (r.esito === "modificato") aggiornati++;
      if (r.rientro && r.esito === "modificato") rientri++;
      if (r.storico) storico++;
    }
    return { n, aggiunti, aggiornati, rientri, storico };
  }, [piano, escluse]);
  const daScrivere = conteggi.aggiunti + conteggi.aggiornati + conteggi.storico + daVerificare.size;

  async function conferma() {
    if (!piano || lavoro) return;
    const parti = [
      conteggi.aggiornati > 0 && (conteggi.aggiornati === 1 ? "1 ausilio da aggiornare" : `${conteggi.aggiornati} ausili da aggiornare`),
      conteggi.rientri > 0 && `di cui ${conteggi.rientri} non più noleggiati`,
      conteggi.aggiunti > 0 && `${conteggi.aggiunti} ausili nuovi`,
      daVerificare.size > 0 && `${daVerificare.size} da segnare “da verificare”`,
      conteggi.storico > 0 && (conteggi.storico === 1 ? "1 noleggio da aggiungere allo storico" : `${conteggi.storico} noleggi da aggiungere allo storico`),
    ].filter(Boolean);
    const si = await confirmAction({
      title: "Aggiornare il gestionale?",
      description: `${parti.join(", ")}. Prima viene salvata una copia di sicurezza: se non riesce, non cambia nulla.`,
      confirmLabel: "Sì, aggiorna",
    });
    if (!si) return;
    setErrore(null);
    setLavoro("scrittura");
    try {
      const { ok, status, body } = await chiama({
        azione: "conferma",
        righe: righeFile,
        opzioni,
        impronta,
        escluse: [...escluse],
        daVerificare: [...daVerificare],
      });
      if (ok) {
        const quando = new Date().toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" });
        setFatto({ ...(body as unknown as Omit<Fatto, "quando">), quando });
        setLavoro(null);
        vaiA(3);
        return;
      }
      const testo = String(body.error ?? "Importazione non riuscita");
      // Sessione scaduta: rifare l'anteprima fallirebbe allo stesso modo.
      // Negli altri casi si mostra subito com'è davvero la situazione.
      if (status !== 401) await calcolaAnteprima(righeFile, opzioni, true);
      setErrore(testo);
    } catch (err) {
      // Risposta mai arrivata: la scrittura potrebbe essere riuscita lo stesso.
      const problema = await calcolaAnteprima(righeFile, opzioni, true);
      setErrore(
        problema
          ? `${networkErrorMessage(err)} Non so dire se l'importazione è arrivata in fondo: quando la rete torna premi “Ricalcola” e guarda cosa resta da fare.`
          : "La connessione si è interrotta. Ho ricalcolato l'anteprima: qui sotto vedi cosa resta da fare. Se non resta niente, l'importazione era riuscita."
      );
      setDaRicalcolare(problema != null);
    } finally {
      setLavoro(null);
    }
  }

  function scarica(p: Piano, eseguita: Fatto | null) {
    const quando = eseguita?.quando ?? new Date().toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" });
    const csv = reportCsv(p, { escluse, daVerificare }, { file: nomeFile, quando, fatto: eseguita != null, storicoFallito: eseguita?.storicoFallito != null });
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${eseguita ? "importazione" : "anteprima"}-noleggi-${new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" })}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function ricomincia() {
    setFogli([]);
    setPiano(null);
    setFatto(null);
    setRigheFile([]);
    vaiA(0);
  }

  const alterna = <T,>(insieme: Set<T>, v: T): Set<T> => {
    const n = new Set(insieme);
    if (!n.delete(v)) n.add(v);
    return n;
  };

  return (
    <div className="wrap wide impnol">
      <header className="page-header">
        <h1 ref={titoloRef} tabIndex={-1} className="impnol-titolo">
          Importa noleggi da file
        </h1>
        <p className="sub">Allinea il gestionale con un elenco Excel o CSV. Prima di scrivere vedi sempre cosa cambia.</p>
      </header>

      <ol className="impnol-passi" aria-label="Avanzamento">
        {PASSI.map((p, i) => (
          <li key={p} className={i === passo ? "corrente" : i < passo ? "fatto" : ""} aria-current={i === passo ? "step" : undefined}>
            <span aria-hidden="true">{i < passo ? "✓" : i + 1}</span> {p}
          </li>
        ))}
      </ol>

      {errore ? (
        <div className="banner error" role="alert">
          {errore}
        </div>
      ) : null}

      {passo === 0 ? (
        <section className="panel">
          <label
            className={`impnol-zona ${trascina ? "sopra" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setTrascina(true);
            }}
            onDragLeave={() => setTrascina(false)}
            onDrop={(e) => {
              e.preventDefault();
              setTrascina(false);
              void apri(e.dataTransfer.files[0]);
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xlsm,.csv,.txt,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={lavoro != null}
              onChange={(e) => void apri(e.target.files?.[0])}
            />
            <b>{lavoro === "lettura" ? "Leggo il file…" : "Scegli il file dei noleggi"}</b>
            <span>oppure trascinalo qui · Excel (.xlsx) o CSV</span>
          </label>
          <ul className="impnol-rassicura">
            <li>Scegliere il file non cambia nulla: prima controlli le colonne, poi vedi l&apos;anteprima.</li>
            <li>Gli ausili non vengono mai eliminati e una cella vuota non cancella quello che c&apos;è già.</li>
            <li>Foto, prezzi di acquisto e vendita non vengono toccati.</li>
          </ul>
        </section>
      ) : null}

      {passo === 1 ? (
        <Colonne
          nomeFile={nomeFile}
          fogli={fogli}
          foglio={foglio}
          intestazione={intestazione}
          mappa={mappa}
          occupato={lavoro != null}
          onFoglio={(i) => scegliFoglio(fogli, i)}
          onIntestazione={(i) => impostaIntestazione(righe, i)}
          onMappa={setMappa}
          onIndietro={ricomincia}
          onAvanti={() => void vaiAnteprima()}
        />
      ) : null}

      {passo === 2 && piano ? (
        <>
          <section className="panel">
            <div className="impnol-testa">
              <div>
                <h2>Cosa succederà</h2>
                <p className="hint">
                  {nomeFile} · {righeFile.length} righe lette. <b>Non è ancora stato scritto nulla.</b>
                </p>
              </div>
              <button type="button" className="btn" onClick={() => scarica(piano, null)}>
                Scarica l&apos;anteprima
              </button>
            </div>
            <dl className="impnol-numeri">
              <Numero n={conteggi.aggiornati} label="da aggiornare" />
              <Numero n={conteggi.rientri} label="di cui non più noleggiati" />
              <Numero n={conteggi.aggiunti} label="nuovi" />
              <Numero n={conteggi.n.invariato} label="già a posto" />
              <Numero n={conteggi.n.errore} label="con errori" tono={conteggi.n.errore > 0 ? "male" : undefined} />
              <Numero n={piano.mancanti.length} label="assenti nel file" tono={piano.mancanti.length > 0 ? "attento" : undefined} />
            </dl>
            <p className="hint">
              {conteggi.storico > 0
                ? conteggi.storico === 1
                  ? "Nello storico verrà aggiunto 1 noleggio che ancora non c'è."
                  : `Nello storico verranno aggiunti ${conteggi.storico} noleggi che ancora non ci sono.`
                : "Lo storico dei noleggi non cambia."}
            </p>
            {piano.avvisiGenerali.map((a) => (
              <div key={a} className="internal-note impnol-avviso">
                {a}
              </div>
            ))}
          </section>

          <Chiarimenti piano={piano} opzioni={opzioni} onCambia={cambiaOpzioni} />

          {daRicalcolare ? (
            <div className="impnol-ricalcola" role="status">
              <span>Hai cambiato una scelta: l&apos;anteprima va aggiornata.</span>
              <button type="button" className="btn primary" disabled={lavoro != null} onClick={() => void ricalcola()}>
                {lavoro === "anteprima" ? "Ricalcolo…" : "Ricalcola"}
              </button>
            </div>
          ) : null}

          <section className="panel">
            <h2>Riga per riga</h2>
            <div className="impnol-filtri" role="group" aria-label="Quali righe mostrare">
              {FILTRI.filter((f) => conteggi.n[f.key] > 0).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`impnol-filtro ${f.key} ${filtro === f.key ? "attivo" : ""}`}
                  aria-pressed={filtro === f.key}
                  onClick={() => {
                    setFiltro(f.key);
                    setQuante(PER_PAGINA);
                  }}
                >
                  {f.label} <b>{conteggi.n[f.key]}</b>
                </button>
              ))}
            </div>
            <TabellaRighe
              righe={piano.righe.filter((r) => filtroDi(r) === filtro)}
              spiega={FILTRI.find((f) => f.key === filtro)?.spiega ?? ""}
              quante={quante}
              escluse={escluse}
              onAltre={() => setQuante((q) => q + PER_PAGINA)}
              onAlterna={(riga) => setEscluse((s) => alterna(s, riga))}
              onTutte={(elenco, includi) =>
                setEscluse((s) => {
                  const n = new Set(s);
                  for (const r of elenco) {
                    if (includi) n.delete(r);
                    else n.add(r);
                  }
                  return n;
                })
              }
            />
          </section>

          {piano.mancanti.length > 0 ? (
            <section className="panel impnol-mancanti">
              <h2>Noleggiati nel gestionale, ma non nel file ({piano.mancanti.length})</h2>
              <p className="hint">
                Forse sono rientrati, forse nel file mancano. <b>Se non fai nulla restano come sono.</b> Spunta quelli da controllare: diventano
                “Da verificare” e tengono nome e telefono del cliente, così puoi chiamarlo.
              </p>
              <div className="card-actions">
                <button type="button" className="btn" onClick={() => setDaVerificare(new Set(piano.mancanti.map((m) => m.codice)))}>
                  Spunta tutti
                </button>
                <button type="button" className="btn" disabled={daVerificare.size === 0} onClick={() => setDaVerificare(new Set())}>
                  Lasciali tutti come sono
                </button>
              </div>
              <ul className="impnol-elenco">
                {piano.mancanti.map((m) => (
                  <li key={m.codice}>
                    <label>
                      <input type="checkbox" checked={daVerificare.has(m.codice)} onChange={() => setDaVerificare((s) => alterna(s, m.codice))} />
                      <span>
                        <b>{m.codice}</b> {m.descrizione}
                        <small>
                          {[m.cliente || "cliente non indicato", m.telefono, m.dal && `dal ${m.dal}`].filter(Boolean).join(" · ")} — {m.motivo}
                        </small>
                      </span>
                      {daVerificare.has(m.codice) ? <span className="pill da_verificare">Da verificare</span> : null}
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="impnol-azioni">
            <button type="button" className="btn" disabled={lavoro != null} onClick={() => vaiA(1)}>
              ← Torna alle colonne
            </button>
            <span className="hint" role="status">
              {lavoro === "scrittura"
                ? "Salvo la copia di sicurezza e poi aggiorno: può volerci un minuto, non chiudere la pagina."
                : conteggi.n.errore > 0
                  ? `${conteggi.n.errore} righe con errori non verranno scritte.`
                  : ""}
            </span>
            <button type="button" className="btn primary" disabled={lavoro != null || daRicalcolare || daScrivere === 0} onClick={() => void conferma()}>
              {lavoro === "scrittura" ? "Aggiornamento in corso…" : daScrivere === 0 ? "Niente da aggiornare" : "Aggiorna il gestionale"}
            </button>
          </div>
        </>
      ) : null}

      {passo === 3 && fatto ? (
        <section className="panel">
          <h2>Importazione completata</h2>
          <div className="banner success" role="status">
            {fatto.aggiornati === 0
              ? "Il magazzino era già a posto"
              : `${fatto.aggiornati === 1 ? "1 ausilio scritto" : `${fatto.aggiornati} ausili scritti`} nel magazzino`}
            {fatto.eventi === 0 ? "" : fatto.eventi === 1 ? ", 1 noleggio aggiunto allo storico" : `, ${fatto.eventi} noleggi aggiunti allo storico`}.{" "}
            {fatto.verificato ? "Ho riletto il foglio: i dati corrispondono." : ""}
          </div>
          {!fatto.verificato ? (
            <div className="banner error">
              Il salvataggio è riuscito, ma rileggendo il foglio qualcosa non corrisponde: forse un collega stava modificando nello stesso momento.
              Ricarica lo stesso file: l&apos;anteprima ti dirà se resta qualcosa da fare.
            </div>
          ) : null}
          {fatto.storicoFallito ? (
            <div className="banner error">
              Il magazzino è aggiornato, ma lo storico dei noleggi no ({fatto.storicoFallito}). Ricarica lo stesso file: verranno aggiunti solo i
              noleggi che mancano, senza doppioni.
            </div>
          ) : null}
          {conteggi.n.errore > 0 ? (
            <p>
              <b>{conteggi.n.errore} righe avevano errori e non sono state scritte.</b> Le trovi nel report.
            </p>
          ) : null}
          <p className="hint impnol-spazio">
            Scarica il report e conservalo: per ogni dato cambiato riporta anche il valore di prima. Una seconda importazione nello stesso giorno
            sostituisce la copia di sicurezza della prima.
          </p>
          <div className="card-actions">
            <button type="button" className="btn primary" onClick={() => scarica(fatto.piano, fatto)}>
              Scarica il report
            </button>
            <Link className="btn impnol-link" href="/admin">
              Vai al Magazzino
            </Link>
            <button type="button" className="btn" onClick={ricomincia}>
              Carica un altro file
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Numero({ n, label, tono }: { n: number; label: string; tono?: "male" | "attento" }) {
  return (
    <div className={tono ?? ""}>
      <dt>{label}</dt>
      <dd>{n}</dd>
    </div>
  );
}

/* ---------- Passo 2: colonne ---------- */

interface ColonneProps {
  nomeFile: string;
  fogli: Foglio[];
  foglio: number;
  intestazione: number;
  mappa: MappaColonne;
  occupato: boolean;
  onFoglio: (i: number) => void;
  onIntestazione: (i: number) => void;
  onMappa: (m: MappaColonne) => void;
  onIndietro: () => void;
  onAvanti: () => void;
}

function Colonne({ nomeFile, fogli, foglio, intestazione, mappa, occupato, onFoglio, onIntestazione, onMappa, onIndietro, onAvanti }: ColonneProps) {
  const { righe, righeNascoste } = fogli[foglio];
  const colonne = useMemo(() => {
    const sotto = righe.slice(intestazione + 1);
    const n = righe.reduce((m, r) => Math.max(m, r.length), 0);
    return Array.from({ length: n }, (_, i) => {
      const esempi: string[] = [];
      for (const r of sotto) {
        const v = mostra(r[i]).trim();
        if (v && v !== righe[intestazione]?.[i]?.v && !esempi.includes(v)) esempi.push(v);
        if (esempi.length === 3) break;
      }
      return { i, titolo: righe[intestazione]?.[i]?.v ?? "", esempi };
    }).filter((c) => c.titolo || c.esempi.length > 0);
  }, [righe, intestazione]);
  const scelti = new Set(Object.values(mappa));
  const senzaCodice = !scelti.has("codice");
  const senzaNoleggi = !scelti.has("cliente") && !scelti.has("stato");

  function cambia(col: number, campo: CampoImport | "") {
    const n: MappaColonne = {};
    // Un campo sta in una colonna sola: sceglierlo qui lo toglie da dov'era.
    for (const [c, x] of Object.entries(mappa)) if (Number(c) !== col && x !== campo) n[Number(c)] = x;
    if (campo) n[col] = campo;
    onMappa(n);
  }

  return (
    <section className="panel">
      <h2>Che cosa c&apos;è in ogni colonna?</h2>
      <p className="hint impnol-spazio">
        Ho abbinato le colonne di <b>{nomeFile}</b> guardando titoli e contenuto. Controlla e correggi dove serve: le colonne “Non usare” vengono
        ignorate.
      </p>

      <div className="field-row">
        {fogli.length > 1 ? (
          <div className="field">
            <label htmlFor="impnol-foglio">Foglio di Excel</label>
            <select id="impnol-foglio" value={foglio} onChange={(e) => onFoglio(Number(e.target.value))}>
              {fogli.map((f, i) => (
                <option key={i} value={i}>
                  {f.nome} ({f.righe.length} righe)
                </option>
              ))}
            </select>
            <p className="hint">Se i noleggi sono divisi in più fogli, importali uno alla volta.</p>
          </div>
        ) : null}
        <div className="field">
          <label htmlFor="impnol-riga">Riga con i titoli delle colonne</label>
          <select id="impnol-riga" value={intestazione} onChange={(e) => onIntestazione(Number(e.target.value))}>
            {righe.slice(0, 30).map((r, i) => {
              const testo = r.map(mostra).filter(Boolean).join(" | ");
              return testo ? (
                <option key={i} value={i}>
                  Riga {i + 1}: {testo.slice(0, 70)}
                </option>
              ) : null;
            })}
          </select>
        </div>
      </div>
      {righeNascoste > 0 ? (
        <div className="internal-note">Questo foglio ha {righeNascoste === 1 ? "una riga nascosta" : `${righeNascoste} righe nascoste`} (di solito da un filtro): vengono lette comunque.</div>
      ) : null}

      <ul className="impnol-colonne">
        {colonne.map((c) => (
          <li key={c.i} className={mappa[c.i] ? "usata" : ""}>
            <div>
              <b>
                <span className="impnol-lettera">{letteraColonna(c.i)}</span> {c.titolo || <i>senza titolo</i>}
              </b>
              <small>{c.esempi.length > 0 ? `es. ${c.esempi.map((e) => (e.length > 40 ? `${e.slice(0, 40)}…` : e)).join(" · ")}` : "vuota"}</small>
            </div>
            <select
              aria-label={`Cosa contiene la colonna ${letteraColonna(c.i)} ${c.titolo}`}
              value={mappa[c.i] ?? ""}
              onChange={(e) => cambia(c.i, e.target.value as CampoImport | "")}
            >
              <option value="">Non usare</option>
              {CAMPI.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                  {scelti.has(x.key) && mappa[c.i] !== x.key ? " (spostala qui)" : ""}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>

      {senzaCodice ? (
        <div className="banner error impnol-sotto">Scegli quale colonna contiene il codice dell&apos;ausilio: senza non si può confrontare nulla.</div>
      ) : senzaNoleggi ? (
        <div className="internal-note impnol-sotto">
          Nessuna colonna indica il cliente o lo stato: verranno aggiornati solo i dati degli ausili, non i noleggi.
        </div>
      ) : null}

      <div className="impnol-azioni">
        <button type="button" className="btn" onClick={onIndietro} disabled={occupato}>
          ← Cambia file
        </button>
        <button type="button" className="btn primary" onClick={onAvanti} disabled={occupato || senzaCodice}>
          {occupato ? "Confronto con il gestionale…" : "Mostra l'anteprima"}
        </button>
      </div>
    </section>
  );
}

/* ---------- Passo 3: domande su valori non riconosciuti ---------- */

function Chiarimenti({ piano, opzioni, onCambia }: { piano: Piano; opzioni: OpzioniImport; onCambia: (o: Partial<OpzioniImport>) => void }) {
  const ambigui = piano.righe.filter((r) => r.problema === "cliente-non-noleggiato").length;
  // Le scelte già fatte restano visibili: dopo il ricalcolo il server non le segnala più.
  const stati = [
    ...piano.statiSconosciuti,
    ...Object.keys(opzioni.stati).filter((k) => !piano.statiSconosciuti.some((s) => s.chiave === k)).map((k) => ({ chiave: k, testo: k, righe: 0 })),
  ];
  const categorie = [
    ...piano.categorieSconosciute,
    ...Object.keys(opzioni.categorie).filter((k) => !piano.categorieSconosciute.some((s) => s.chiave === k)).map((k) => ({ chiave: k, testo: k, righe: 0 })),
  ];
  const chiediUnita = piano.tariffeSenzaUnita > 0 || opzioni.unitaPredefinita != null;
  const chiediCliente = ambigui > 0 || opzioni.clienteSuNonNoleggiato === "ignora";
  if (stati.length === 0 && categorie.length === 0 && !chiediUnita && !chiediCliente) return null;

  const senza = <T extends object>(o: T, k: string): T => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k)) as T;
  const righe = (n: number) => (n > 0 ? ` (${n === 1 ? "1 riga" : `${n} righe`})` : "");

  return (
    <section className="panel impnol-chiarimenti">
      <h2>Aiutami a capire il file</h2>
      <p className="hint impnol-spazio">Rispondi solo se sai la risposta: quello che resta senza risposta non viene scritto.</p>
      {stati.map((s) => (
        <div className="field" key={`s-${s.chiave}`}>
          <label htmlFor={`impnol-s-${s.chiave}`}>
            Stato “{s.testo}”{righe(s.righe)}
          </label>
          <select
            id={`impnol-s-${s.chiave}`}
            value={opzioni.stati[s.chiave] ?? ""}
            onChange={(e) =>
              onCambia({
                stati: e.target.value ? { ...opzioni.stati, [s.chiave]: e.target.value as DeviceStatus | "ignora" } : senza(opzioni.stati, s.chiave),
              })
            }
          >
            <option value="">Non so: non scrivere queste righe</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                Significa “{o.label}”
              </option>
            ))}
            <option value="ignora">Non è uno stato: ignora questa scritta</option>
          </select>
        </div>
      ))}
      {categorie.map((c) => (
        <div className="field" key={`c-${c.chiave}`}>
          <label htmlFor={`impnol-c-${c.chiave}`}>
            {c.chiave ? `Categoria “${c.testo}”` : "Ausili nuovi senza categoria"}
            {righe(c.righe)}
          </label>
          <select
            id={`impnol-c-${c.chiave}`}
            value={opzioni.categorie[c.chiave] ?? ""}
            onChange={(e) =>
              onCambia({ categorie: e.target.value ? { ...opzioni.categorie, [c.chiave]: e.target.value } : senza(opzioni.categorie, c.chiave) })
            }
          >
            <option value="">Non so: non aggiungere gli ausili nuovi, lascia com&apos;è gli altri</option>
            {piano.categorie.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </div>
      ))}
      {chiediUnita ? (
        <div className="field">
          <label htmlFor="impnol-unita">Le tariffe senza indicazione sono{righe(piano.tariffeSenzaUnita)}</label>
          <select
            id="impnol-unita"
            value={opzioni.unitaPredefinita ?? ""}
            onChange={(e) => onCambia({ unitaPredefinita: (e.target.value || null) as UnitaFile | null })}
          >
            <option value="">Non so: non importare le tariffe</option>
            <option value="giorno">Al giorno</option>
            <option value="settimana">A settimana</option>
            <option value="mese">Al mese (il gestionale non le gestisce: non verranno importate)</option>
          </select>
        </div>
      ) : null}
      {chiediCliente ? (
        <div className="field">
          <label htmlFor="impnol-cliente">Righe non noleggiate ma con un cliente scritto{righe(ambigui)}</label>
          <select
            id="impnol-cliente"
            value={opzioni.clienteSuNonNoleggiato}
            onChange={(e) => onCambia({ clienteSuNonNoleggiato: e.target.value as OpzioniImport["clienteSuNonNoleggiato"] })}
          >
            <option value="errore">Non scriverle, le controllo io</option>
            <option value="ignora">È l&apos;ultimo cliente: vale lo stato, ignora il nome</option>
          </select>
        </div>
      ) : null}
    </section>
  );
}

/* ---------- Passo 3: righe ---------- */

interface TabellaProps {
  righe: RigaPiano[];
  spiega: string;
  quante: number;
  escluse: Set<number>;
  onAltre: () => void;
  onAlterna: (riga: number) => void;
  onTutte: (righe: number[], includi: boolean) => void;
}

function TabellaRighe({ righe, spiega, quante, escluse, onAltre, onAlterna, onTutte }: TabellaProps) {
  const selezionabili = righe.filter(scrivibile).map((r) => r.riga);
  const incluse = selezionabili.filter((r) => !escluse.has(r)).length;
  if (righe.length === 0) return <p className="hint">Nessuna riga in questo gruppo.</p>;
  return (
    <>
      <p className="hint impnol-spazio">{spiega}</p>
      {selezionabili.length > 0 ? (
        <label className="impnol-tutte">
          <input
            type="checkbox"
            checked={incluse === selezionabili.length}
            ref={(el) => {
              if (el) el.indeterminate = incluse > 0 && incluse < selezionabili.length;
            }}
            onChange={() => onTutte(selezionabili, incluse < selezionabili.length)}
          />
          {incluse} su {selezionabili.length} verranno scritte
        </label>
      ) : null}
      <table className="impnol-tabella">
        <thead>
          <tr>
            <th>Scrivi</th>
            <th>Riga</th>
            <th>Codice</th>
            <th>Cosa cambia</th>
          </tr>
        </thead>
        <tbody>
          {righe.slice(0, quante).map((r) => {
            const fuori = escluse.has(r.riga);
            return (
              <tr key={r.riga} className={fuori ? "esclusa" : ""}>
                <td>
                  {scrivibile(r) ? (
                    <input type="checkbox" checked={!fuori} onChange={() => onAlterna(r.riga)} aria-label={`Scrivi la riga ${r.riga}, codice ${r.codice}`} />
                  ) : null}
                </td>
                <td className="impnol-riga">{r.riga}</td>
                <td>
                  <b>{r.codice || "—"}</b>
                  {r.descrizione ? <small>{r.descrizione}</small> : null}
                </td>
                <td>
                  {r.motivi.map((m) => (
                    <p key={m} className={r.esito === "errore" ? "impnol-errore" : "impnol-nota"}>
                      {m}
                    </p>
                  ))}
                  {r.modifiche.length > 0 ? (
                    <ul className="impnol-modifiche">
                      {r.modifiche.map((m) => (
                        <li key={m.campo}>
                          <span>{m.campo}</span>{" "}
                          {r.esito === "nuovo" ? (
                            <ins>{m.dopo}</ins>
                          ) : (
                            <>
                              {m.prima ? <del>{m.prima}</del> : <i>vuoto</i>} <span aria-label="diventa">→</span> {m.dopo ? <ins>{m.dopo}</ins> : <i>vuoto</i>}
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {r.avvisi.map((a) => (
                    <p key={a} className="impnol-attenzione">
                      {a}
                    </p>
                  ))}
                  {r.storico ? <p className="impnol-nota">{fuori ? "Escluso anche dallo storico." : "Verrà aggiunto allo storico noleggi."}</p> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {righe.length > quante ? (
        <button type="button" className="btn" onClick={onAltre}>
          Mostra altre {Math.min(PER_PAGINA, righe.length - quante)} righe (ne restano {righe.length - quante})
        </button>
      ) : null}
    </>
  );
}
