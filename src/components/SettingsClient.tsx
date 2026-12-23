"use client";

import "@/app/styles/impostazioni.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { parseNumero } from "@/lib/importo";
import { preparaImmagine } from "@/lib/riduci-immagine";
import type { Catalogo } from "@/lib/catalogo";
import type { CompanySettings } from "@/lib/settings";
import type { SnapshotStatus } from "@/lib/snapshot";
import type { AdminUser } from "@/lib/users";
import { BackupManager, inRitardo } from "./BackupManager";
import { CategoriesManager } from "./CategoriesManager";
import { useConfirm } from "./ConfirmDialog";
import { LogoutButton } from "./LogoutButton";
import { NumerazioneContratti } from "./NumerazioneContratti";
import { OperatoriManager } from "./OperatoriManager";
import { TariffeManager } from "./TariffeManager";
import { Toast } from "./Toast";
import { TwoFactorSettings } from "./TwoFactorSettings";
import { useModificheNonSalvate } from "./useModificheNonSalvate";
import { UsersManager } from "./UsersManager";

interface SettingsClientProps {
  schedaIniziale: string | null;
  // null ovunque = lettura non riuscita (vedi page.tsx), non "vuoto".
  initialSettings: CompanySettings | null;
  initialUsers: AdminUser[] | null;
  initialCatalogo: Catalogo | null;
  initialBackupStatus: SnapshotStatus | null;
  backupAutomaticoAttivo: boolean;
  currentUsername: string;
  mainUsername: string | null;
  twoFactorUsernames: string[] | null;
  initialOperatori: string[] | null;
}

const TABS = [
  { key: "azienda", label: "Azienda" },
  { key: "categorie", label: "Categorie" },
  { key: "tariffe", label: "Tariffe" },
  { key: "fidelity", label: "Fidelity" },
  { key: "utenti", label: "Utenti e operatori" },
  { key: "sicurezza", label: "Il tuo accesso" },
  { key: "backup", label: "Backup" },
] as const;

type SettingsTab = (typeof TABS)[number]["key"];

type CampoTesto =
  | "ragioneSociale"
  | "indirizzo"
  | "partitaIva"
  | "telefono"
  | "condizioniGenerali"
  | "informativaPrivacy"
  | "regolamentoFedelta"
  | "informativaPrivacyFedelta";
type CampoNumero = "puntiPerEuro" | "sogliaPremioPunti" | "sogliaPremioEuro";
type Campo = CampoTesto | CampoNumero;
type Bozza = Record<Campo, string>;

const DATI: Campo[] = ["ragioneSociale", "indirizzo", "partitaIva", "telefono"];
const TESTI: Campo[] = ["condizioniGenerali", "informativaPrivacy"];
const PUNTI: CampoNumero[] = ["puntiPerEuro", "sogliaPremioPunti", "sogliaPremioEuro"];
const TESTI_FIDELITY: Campo[] = ["regolamentoFedelta", "informativaPrivacyFedelta"];

const SCHEDA_DEI_CAMPI: { scheda: SettingsTab; campi: Campo[] }[] = [
  { scheda: "azienda", campi: [...DATI, ...TESTI] },
  { scheda: "fidelity", campi: [...PUNTI, ...TESTI_FIDELITY] },
];

const NOMI_NUMERI: Record<CampoNumero, string> = {
  puntiPerEuro: "Punti per ogni euro speso",
  sogliaPremioPunti: "Punti necessari per il premio",
  sogliaPremioEuro: "Valore del premio",
};

/** Tutto in testo, numeri compresi e con la virgola: con un numero vero
 * nello stato, svuotare il campo per riscriverlo faceva comparire uno 0. */
function inBozza(s: CompanySettings): Bozza {
  const num = (n: number) => String(n).replace(".", ",");
  return {
    ragioneSociale: s.ragioneSociale,
    indirizzo: s.indirizzo,
    partitaIva: s.partitaIva,
    telefono: s.telefono,
    condizioniGenerali: s.condizioniGenerali,
    informativaPrivacy: s.informativaPrivacy,
    regolamentoFedelta: s.regolamentoFedelta,
    informativaPrivacyFedelta: s.informativaPrivacyFedelta,
    puntiPerEuro: num(s.puntiPerEuro),
    sogliaPremioPunti: num(s.sogliaPremioPunti),
    sogliaPremioEuro: num(s.sogliaPremioEuro),
  };
}

/** Cifra di controllo della partita IVA italiana. Serve a un avviso, non a
 * un blocco: potrebbe essere scritta con un prefisso o una nota accanto. */
function partitaIvaDubbia(v: string): boolean {
  const cifre = v.replace(/[\s.]/g, "").replace(/^IT/i, "");
  if (!cifre) return false;
  if (!/^\d{11}$/.test(cifre)) return true;
  const somma = [...cifre].reduce((tot, c, i) => {
    const n = Number(c) * (i % 2 === 1 ? 2 : 1);
    return tot + (n > 9 ? n - 9 : n);
  }, 0);
  return somma % 10 !== 0;
}

export function SettingsClient({
  schedaIniziale,
  initialSettings,
  initialUsers,
  initialCatalogo,
  initialBackupStatus,
  backupAutomaticoAttivo,
  currentUsername,
  mainUsername,
  twoFactorUsernames,
  initialOperatori,
}: SettingsClientProps) {
  const [tab, setTab] = useState<SettingsTab>(() => TABS.find((t) => t.key === schedaIniziale)?.key ?? "azienda");
  const [salvate, setSalvate] = useState(initialSettings);
  const [bozza, setBozza] = useState<Bozza | null>(() => (initialSettings ? inBozza(initialSettings) : null));
  const [catalogo, setCatalogo] = useState(initialCatalogo);
  // Un oggetto nuovo a ogni avviso: due uguali di fila fanno ripartire il
  // tempo invece di sparire con quello del primo.
  const [toast, setToast] = useState<{ testo: string } | null>(null);
  const tabRefs = useRef<Partial<Record<SettingsTab, HTMLButtonElement | null>>>({});

  const riferimento = salvate ? inBozza(salvate) : null;
  const modificato = (c: Campo) => Boolean(bozza && riferimento && bozza[c] !== riferimento[c]);
  const schedeModificate = SCHEDA_DEI_CAMPI.filter((s) => s.campi.some(modificato)).map((s) => s.scheda);
  useModificheNonSalvate(schedeModificate.length > 0);

  const [backupInRitardo, setBackupInRitardo] = useState(
    () => initialBackupStatus !== null && inRitardo(initialBackupStatus.primario.ultimo)
  );

  const showToast = useCallback((testo: string) => setToast({ testo }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  // Su telefono la barra scorre: la scheda attiva deve restare visibile
  // anche quando la si raggiunge da un link o con la tastiera.
  useEffect(() => {
    tabRefs.current[tab]?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [tab]);

  // La scheda aperta sta nell'indirizzo: ricaricando si resta dov'si era, e
  // da altre pagine si può puntare dritto a quella giusta.
  function apri(key: SettingsTab) {
    setTab(key);
    window.history.replaceState(null, "", `?scheda=${key}`);
  }

  function onTabKeyDown(e: React.KeyboardEvent, i: number) {
    const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const prossima =
      e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : passo ? (i + passo + TABS.length) % TABS.length : null;
    if (prossima === null) return;
    e.preventDefault();
    apri(TABS[prossima].key);
    tabRefs.current[TABS[prossima].key]?.focus();
  }

  const scrivi = (campo: Campo, valore: string) => setBozza((b) => (b ? { ...b, [campo]: valore } : b));

  /** Salva solo i campi del riquadro: quelli degli altri, modificati e non
   * ancora salvati, restano in sospeso nella pagina. */
  async function salva(campi: Campo[]) {
    if (!bozza) return;
    const dati: Record<string, string | number> = {};
    for (const c of campi) {
      if ((PUNTI as Campo[]).includes(c)) {
        const n = parseNumero(bozza[c]);
        if (n == null || n < 0) {
          throw new Error(`${NOMI_NUMERI[c as CampoNumero]}: scrivi un numero, zero o più (es. 1,5).`);
        }
        dati[c] = n;
      } else {
        dati[c] = bozza[c];
      }
    }
    const res = await fetch("/api/impostazioni", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dati),
    });
    const body = await readJson(res);
    if (!res.ok) throw new Error(body.error || "Salvataggio non riuscito");
    const nuove = body.settings as CompanySettings;
    setSalvate(nuove);
    const pulita = inBozza(nuove);
    setBozza((b) => {
      const next = { ...(b ?? pulita) };
      for (const c of campi) next[c] = pulita[c];
      return next;
    });
    showToast("Impostazioni salvate");
  }

  function annulla(campi: Campo[]) {
    if (!riferimento) return;
    setBozza((b) => {
      const next = { ...(b ?? riferimento) };
      for (const c of campi) next[c] = riferimento[c];
      return next;
    });
  }

  const comuni = (campi: Campo[]) => ({
    modificato: campi.some(modificato),
    onSalva: () => salva(campi),
    onAnnulla: () => annulla(campi),
  });

  const pannello = (key: SettingsTab) => ({
    role: "tabpanel",
    id: `imp-pannello-${key}`,
    "aria-labelledby": `imp-scheda-${key}`,
    hidden: tab !== key,
  });

  return (
    <div className="wrap wide imp">
      <header className="page-header">
        <h1>Impostazioni</h1>
        <p className="sub">Dati del negozio, listino, accessi e copie di sicurezza.</p>
      </header>

      <div className="tabs imp-tabs" role="tablist" aria-label="Sezioni delle impostazioni">
        {TABS.map((t, i) => (
          <button
            key={t.key}
            ref={(el) => {
              tabRefs.current[t.key] = el;
            }}
            id={`imp-scheda-${t.key}`}
            className={`tab ${tab === t.key ? "active" : ""}`}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            aria-controls={`imp-pannello-${t.key}`}
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => apri(t.key)}
            onKeyDown={(e) => onTabKeyDown(e, i)}
          >
            {t.label}
            {schedeModificate.includes(t.key) ? (
              <span className="imp-punto" role="img" aria-label="modifiche non salvate" />
            ) : t.key === "backup" && backupInRitardo ? (
              <span className="imp-punto" role="img" aria-label="da controllare" />
            ) : null}
          </button>
        ))}
      </div>

      {/* I pannelli restano tutti montati (nascosti, non smontati): cambiare
          scheda a metà di un modulo non deve cancellare quello che si stava
          scrivendo. */}
      <div {...pannello("azienda")}>
        {bozza && salvate ? (
          <>
            <Riquadro
              titolo="Dati aziendali"
              descrizione="Compaiono nell'intestazione di tutti i documenti stampati."
              {...comuni(DATI)}
            >
              <div className="field">
                <label htmlFor="imp-ragione">Ragione sociale</label>
                <input
                  id="imp-ragione"
                  value={bozza.ragioneSociale}
                  onChange={(e) => scrivi("ragioneSociale", e.target.value)}
                  maxLength={150}
                  autoComplete="off"
                />
              </div>
              <div className="field">
                <label htmlFor="imp-indirizzo">Indirizzo sede</label>
                <input
                  id="imp-indirizzo"
                  value={bozza.indirizzo}
                  onChange={(e) => scrivi("indirizzo", e.target.value)}
                  maxLength={200}
                  autoComplete="off"
                />
              </div>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="imp-piva">Partita IVA</label>
                  <input
                    id="imp-piva"
                    value={bozza.partitaIva}
                    onChange={(e) => scrivi("partitaIva", e.target.value)}
                    maxLength={30}
                    inputMode="numeric"
                    autoComplete="off"
                    aria-describedby="imp-piva-avviso"
                  />
                  <p id="imp-piva-avviso" className="imp-avviso-campo" aria-live="polite">
                    {partitaIvaDubbia(bozza.partitaIva)
                      ? "Controlla il numero: una partita IVA italiana ha 11 cifre e questa non torna."
                      : ""}
                  </p>
                </div>
                <div className="field">
                  <label htmlFor="imp-telefono">Telefono</label>
                  <input
                    id="imp-telefono"
                    type="tel"
                    value={bozza.telefono}
                    onChange={(e) => scrivi("telefono", e.target.value)}
                    maxLength={60}
                    autoComplete="off"
                  />
                </div>
              </div>
            </Riquadro>

            <section className="panel">
              <h2>Firma sui documenti</h2>
              <p className="hint imp-intro">Si salva appena scelta: da quel momento compare sulle nuove stampe.</p>
              <div className="imp-immagini">
                <ImmagineAziendale
                  campo="firmaDirezioneUrl"
                  titolo="Firma della direzione"
                  descrizione="Sulla dichiarazione di conformità delle fascicolazioni plantari. Va bene anche la foto di una firma su foglio bianco."
                  vuoto="Nessuna firma: sulla stampa resta la riga vuota da firmare a mano."
                  valore={salvate.firmaDirezioneUrl}
                  onSalvate={setSalvate}
                  onToast={showToast}
                />
              </div>
            </section>

            <Riquadro
              titolo="Testi legali sui documenti"
              descrizione="Le clausole si stampano sui contratti di noleggio. La privacy va sul foglio che ogni cliente firma una volta sola. Falli rivedere da un legale o consulente: in particolare i tempi di conservazione dei dati e le informazioni sulla salute che un ausilio può far emergere."
              {...comuni(TESTI)}
            >
              <TestoLegale
                id="imp-condizioni"
                etichetta="Clausole del contratto di noleggio"
                aiuto="Una clausola per riga, con il suo numero davanti (es. “1. …”). La riga con “artt. 1341 e 1342”, senza numero, si stampa sopra la seconda firma del cliente: se aggiungi o togli clausole, controlla i numeri che cita."
                valore={bozza.condizioniGenerali}
                onChange={(v) => scrivi("condizioniGenerali", v)}
              />
              <TestoLegale
                id="imp-privacy"
                etichetta="Informativa privacy"
                aiuto="Un paragrafo per riga. I due consensi (dati e promozioni su WhatsApp) e la firma si aggiungono da soli."
                valore={bozza.informativaPrivacy}
                onChange={(v) => scrivi("informativaPrivacy", v)}
              />
            </Riquadro>
            <NumerazioneContratti onToast={showToast} />
          </>
        ) : (
          <NonLetto cosa="i dati aziendali" />
        )}
      </div>

      <div {...pannello("categorie")}>
        {catalogo ? (
          <CategoriesManager catalogo={catalogo} onCatalogo={setCatalogo} onToast={showToast} />
        ) : (
          <NonLetto cosa="le categorie" />
        )}
      </div>

      <div {...pannello("tariffe")}>
        {catalogo ? (
          <TariffeManager catalogo={catalogo} onCatalogo={setCatalogo} onToast={showToast} />
        ) : (
          <NonLetto cosa="le tariffe" />
        )}
      </div>

      <div {...pannello("fidelity")}>
        {bozza && salvate ? (
          <>
            <Riquadro
              titolo="Punti e premio"
              descrizione="I punti si accreditano da soli quando una commessa passa a “Ritirata”."
              {...comuni(PUNTI)}
            >
              <div className="imp-tre-campi">
                {PUNTI.map((c) => (
                  <div className="field" key={c}>
                    <label htmlFor={`imp-${c}`}>
                      {NOMI_NUMERI[c]}
                      {c === "sogliaPremioEuro" ? " (€)" : ""}
                    </label>
                    <input
                      id={`imp-${c}`}
                      inputMode="decimal"
                      value={bozza[c]}
                      onChange={(e) => scrivi(c, e.target.value)}
                      autoComplete="off"
                      required
                    />
                  </div>
                ))}
              </div>
              <EsempioFidelity bozza={bozza} />
            </Riquadro>

            <Riquadro
              titolo="Testi del modulo di adesione"
              descrizione="Stampati sul modulo che firma chi si iscrive. Falli rivedere da un legale o consulente. L'informativa è diversa da quella del noleggio (scheda Azienda) perché riguarda i dati della carta fedeltà."
              azione={
                <a className="btn" href="/api/documento-fidelity" target="_blank" rel="noreferrer">
                  Vedi il modulo (PDF)
                </a>
              }
              {...comuni(TESTI_FIDELITY)}
            >
              <TestoLegale
                id="imp-regolamento"
                etichetta="Regolamento fedeltà"
                valore={bozza.regolamentoFedelta}
                onChange={(v) => scrivi("regolamentoFedelta", v)}
              />
              <TestoLegale
                id="imp-privacy-fidelity"
                etichetta="Informativa privacy fedeltà"
                valore={bozza.informativaPrivacyFedelta}
                onChange={(v) => scrivi("informativaPrivacyFedelta", v)}
              />
            </Riquadro>
          </>
        ) : (
          <NonLetto cosa="le regole fedeltà" />
        )}
      </div>

      <div {...pannello("utenti")}>
        {initialUsers ? (
          <UsersManager
            initialUsers={initialUsers}
            currentUsername={currentUsername}
            mainUsername={mainUsername}
            initialTwoFactorUsernames={twoFactorUsernames}
            onToast={showToast}
          />
        ) : (
          <NonLetto cosa="gli utenti" />
        )}
        {initialOperatori ? (
          <OperatoriManager initialOperatori={initialOperatori} onToast={showToast} />
        ) : (
          <NonLetto cosa="gli operatori" />
        )}
      </div>

      <div {...pannello("sicurezza")}>
        <section className="panel imp-sessione">
          <div>
            <h2>La tua sessione</h2>
            <p className="hint">
              {currentUsername ? (
                <>
                  Sei dentro come <b>{currentUsername}</b>.{" "}
                </>
              ) : null}
              Su un computer condiviso esci quando hai finito.
            </p>
          </div>
          <LogoutButton className="btn" />
        </section>
        {twoFactorUsernames ? (
          <TwoFactorSettings
            initialEnabled={twoFactorUsernames.some((u) => u.toLowerCase() === currentUsername.toLowerCase())}
          />
        ) : (
          <NonLetto cosa="lo stato del 2FA" />
        )}
      </div>

      <div {...pannello("backup")}>
        {initialBackupStatus ? (
          <BackupManager
            initialStatus={initialBackupStatus}
            automaticoAttivo={backupAutomaticoAttivo}
            onEseguito={() => setBackupInRitardo(false)}
            onToast={showToast}
          />
        ) : (
          <NonLetto cosa="lo stato dei backup" />
        )}
      </div>

      <Toast message={toast?.testo ?? null} />
    </div>
  );
}

function NonLetto({ cosa }: { cosa: string }) {
  return (
    <div className="banner error imp-non-letto" role="alert">
      <span>
        Non è stato possibile leggere {cosa} da Google Sheets. I dati non sono persi: riprova fra qualche secondo.
      </span>
      <button className="btn" type="button" onClick={() => window.location.reload()}>
        Ricarica
      </button>
    </div>
  );
}

interface RiquadroProps {
  titolo: string;
  descrizione: string;
  modificato: boolean;
  onSalva: () => Promise<void>;
  onAnnulla: () => void;
  azione?: React.ReactNode;
  children: React.ReactNode;
}

/** Un gruppo di campi con il suo salvataggio: esito ed errori compaiono
 * accanto al pulsante premuto, non in cima a una pagina lunga. */
function Riquadro({ titolo, descrizione, modificato, onSalva, onAnnulla, azione, children }: RiquadroProps) {
  const [salvando, setSalvando] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (salvando || !modificato) return;
    setSalvando(true);
    setErrore(null);
    try {
      await onSalva();
    } catch (err) {
      setErrore(networkErrorMessage(err));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2>{titolo}</h2>
      <p className="hint imp-intro">{descrizione}</p>
      {/* disabled: ciò che si scrivesse durante il salvataggio verrebbe
          sostituito dalla risposta del server. */}
      <fieldset className="imp-campi" disabled={salvando}>
        {children}
      </fieldset>
      {errore ? (
        <div className="banner error" role="alert">
          {errore}
        </div>
      ) : null}
      <div className="card-actions imp-azioni">
        <button className="btn primary" type="submit" disabled={salvando || !modificato}>
          {salvando ? "Salvataggio…" : "Salva"}
        </button>
        {modificato && !salvando ? (
          <button
            className="btn ghost"
            type="button"
            onClick={() => {
              setErrore(null);
              onAnnulla();
            }}
          >
            Annulla modifiche
          </button>
        ) : null}
        <span className={`imp-stato ${modificato ? "da-salvare" : ""}`} aria-live="polite">
          {modificato && !salvando ? "Modifiche non salvate" : ""}
        </span>
        {azione ? <span className="imp-azione-destra">{azione}</span> : null}
      </div>
    </form>
  );
}

function TestoLegale({
  id,
  etichetta,
  aiuto,
  valore,
  onChange,
}: {
  id: string;
  etichetta: string;
  aiuto?: string;
  valore: string;
  onChange: (v: string) => void;
}) {
  const segnaposto = /\[Testo segnaposto/i.test(valore);
  return (
    <div className="field">
      <label htmlFor={id}>{etichetta}</label>
      <textarea
        id={id}
        className="imp-testo-legale"
        rows={7}
        value={valore}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={`${id}-nota`}
      />
      <p id={`${id}-nota`} className={segnaposto ? "imp-avviso-campo" : "hint"}>
        {segnaposto
          ? "Contiene ancora la nota tra parentesi quadre “[Testo segnaposto…]”, che viene stampata anche sui documenti dei clienti: toglila quando il testo è stato verificato."
          : `${aiuto ? `${aiuto} ` : ""}Se lo svuoti e salvi, torna il testo predefinito.`}
      </p>
    </div>
  );
}

function EsempioFidelity({ bozza }: { bozza: Bozza }) {
  const perEuro = parseNumero(bozza.puntiPerEuro);
  const soglia = parseNumero(bozza.sogliaPremioPunti);
  const premio = parseNumero(bozza.sogliaPremioEuro);
  if (perEuro == null || soglia == null || premio == null || perEuro < 0 || soglia < 0 || premio < 0) return null;
  const fmt = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  return (
    <p className="imp-esempio">
      {perEuro === 0 ? (
        "Con zero punti per euro il programma è in pausa: le commesse ritirate non accreditano nulla."
      ) : (
        <>
          Una commessa da 120 € dà <b>{fmt(Math.floor(120 * perEuro))} punti</b>.
          {soglia > 0 ? (
            <>
              {" "}
              Il premio da <b>{fmt(premio)} €</b> arriva a {fmt(soglia)} punti, cioè dopo circa {fmt(soglia / perEuro)}{" "}
              € di spesa.
            </>
          ) : null}{" "}
          Lo sconto non è automatico: lo applica l&apos;operatore.
        </>
      )}
    </p>
  );
}

function ImmagineAziendale({
  campo,
  titolo,
  descrizione,
  vuoto,
  valore,
  onSalvate,
  onToast,
}: {
  campo: "firmaDirezioneUrl";
  titolo: string;
  descrizione: string;
  vuoto: string;
  valore: string;
  onSalvate: (s: CompanySettings) => void;
  onToast: (m: string) => void;
}) {
  const conferma = useConfirm();
  const inputRef = useRef<HTMLInputElement>(null);
  const [occupato, setOccupato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  // Il salvataggio è immediato: chi sceglie il file sbagliato deve poter
  // tornare indietro senza dover ritrovare l'immagine di prima.
  const [precedente, setPrecedente] = useState<string | null>(null);

  async function esegui(richiesta: () => Promise<Response>, messaggio: string, daRicordare: string | null) {
    setOccupato(true);
    setErrore(null);
    try {
      const res = await richiesta();
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Salvataggio non riuscito");
      onSalvate(body.settings);
      setPrecedente(daRicordare);
      onToast(messaggio);
    } catch (err) {
      setErrore(networkErrorMessage(err));
    } finally {
      setOccupato(false);
    }
  }

  const imposta = (nuovo: string, messaggio: string, daRicordare: string | null) =>
    esegui(
      () =>
        fetch("/api/impostazioni", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [campo]: nuovo }),
        }),
      messaggio,
      daRicordare
    );

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Azzerato subito: riscegliere lo stesso file dopo un errore deve
    // comunque far ripartire il caricamento.
    e.target.value = "";
    if (!file) return;
    await esegui(
      async () => {
        const form = new FormData();
        form.append("file", await preparaImmagine(file));
        form.append("campo", campo);
        return fetch("/api/upload-logo", { method: "POST", body: form });
      },
      `${titolo}: immagine salvata`,
      valore || null
    );
  }

  async function togli() {
    const ok = await conferma({
      title: "Togliere la firma dai documenti?",
      description: vuoto,
      confirmLabel: "Togli",
      tone: "danger",
    });
    if (ok) await imposta("", `${titolo}: immagine tolta`, valore);
  }

  return (
    <div className="imp-immagine">
      <h3>{titolo}</h3>
      <p className="hint">{descrizione}</p>
      <div className="imp-immagine-anteprima" aria-busy={occupato}>
        {valore ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={valore} alt={`${titolo} attuale`} />
        ) : (
          <span>{vuoto}</span>
        )}
      </div>
      {errore ? (
        <div className="banner error" role="alert">
          {errore}
        </div>
      ) : null}
      {/* Il selettore file vero resta nascosto: il pulsante lo apre. Così il
          comando ha lo stesso aspetto di tutti gli altri. */}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={onFile}
        disabled={occupato}
        hidden
      />
      <div className="card-actions">
        <button className="btn" type="button" onClick={() => inputRef.current?.click()} disabled={occupato}>
          {occupato ? "Salvataggio…" : valore ? "Cambia" : "Scegli immagine"}
        </button>
        {valore ? (
          <button className="btn ghost imp-elimina" type="button" onClick={togli} disabled={occupato}>
            Togli
          </button>
        ) : null}
        {precedente !== null && precedente !== valore ? (
          <button
            className="btn ghost"
            type="button"
            onClick={() => imposta(precedente, `${titolo}: ripristinata l'immagine di prima`, valore || null)}
            disabled={occupato}
          >
            Rimetti quella di prima
          </button>
        ) : null}
      </div>
    </div>
  );
}
