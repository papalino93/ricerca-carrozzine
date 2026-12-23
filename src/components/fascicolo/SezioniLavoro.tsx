"use client";

// Prescrizione, produzione, consegna e visite di controllo.

import { useState } from "react";
import { todayIso } from "@/lib/dates";
import { componiMatricolaAsl, type FaseProduzione, type VisitaControllo } from "@/lib/fascicoli-types";
import { AutocompleteInput } from "../AutocompleteInput";
import { useConfirm } from "../ConfirmDialog";
import { IconStampa } from "../ReceptionIcons";
import { Allegati } from "./Allegati";
import { Campo, CampoData, CampoNote, CampoNumero, CampoTesto, Gruppo, piuMesiIso, Scelta, Spunta } from "./campi";
import { conDataSincronizzata } from "./SezioniCliniche";
import type { EditorFascicolo } from "./useFascicolo";

export function SezionePrescrizione({ editor }: { editor: EditorFascicolo }) {
  const { fascicolo, modifica, modificaSezione } = editor;
  const p = fascicolo.contenuto.prescrizione;
  const set = (patch: Partial<typeof p>) => modificaSezione("prescrizione", patch);

  return (
    <>
      <Gruppo titolo="Dispositivo e prezzo">
        <div className="form-grid">
          <CampoTesto label="Descrizione materiale" value={p.descrizioneMateriale} onChange={(v) => set({ descrizioneMateriale: v ?? "" })} />
          <CampoTesto label="Quantità" value={p.quantita} onChange={(v) => set({ quantita: v ?? "" })} />
          <CampoNumero campo="importo" label="Importo (IVA inclusa)" euro value={p.importo} onChange={(v) => set({ importo: v })} />
          <CampoData label="Data ordine" value={p.dataOrdine} onChange={(v) => modifica((f) => conDataSincronizzata(f, "dataOrdine", v))} />
        </div>
        <Spunta checked={p.dispositivoDetraibile} label="Dispositivo medico detraibile" onChange={(v) => set({ dispositivoDetraibile: v })} />
      </Gruppo>

      <Gruppo titolo="Documentazione medica">
        <Spunta checked={p.richiestaMedica} label="Richiesta medica presentata" onChange={(v) => set({ richiestaMedica: v })} />
        {p.richiestaMedica ? (
          <div className="form-grid fe-dettaglio">
            <CampoTesto label="Medico prescrittore" value={p.medicoPrescrittore} onChange={(v) => set({ medicoPrescrittore: v })} />
            <CampoData label="Data prescrizione" value={p.dataPrescrizione} suggerimento={null} onChange={(v) => set({ dataPrescrizione: v })} />
          </div>
        ) : null}
        <Spunta
          checked={p.documentazioneDiagnostica}
          label="Documentazione diagnostica presentata"
          onChange={(v) => set({ documentazioneDiagnostica: v })}
        />
        <Spunta checked={p.praticaAsl} label="Pratica autorizzata da ASL/SSN" onChange={(v) => set({ praticaAsl: v })} />
        {p.praticaAsl ? (
          <div className="form-grid fe-dettaglio">
            <CampoTesto
              label="Numero autorizzazione ASL"
              value={p.autorizzazioneAslNumero}
              placeholder="Es. 16/6203.64983"
              onChange={(v) => set({ autorizzazioneAslNumero: v })}
            />
            <CampoData
              label="Data autorizzazione ASL"
              value={p.dataAutorizzazioneAsl}
              suggerimento={null}
              onChange={(v) => set({ dataAutorizzazioneAsl: v })}
            />
          </div>
        ) : null}
        <div style={{ marginTop: 12 }}>
          <CampoNote label="Note" value={p.note} onChange={(v) => set({ note: v })} />
        </div>
      </Gruppo>

      <Allegati numero={fascicolo.numero} />
    </>
  );
}

/** Le due fasi per cui il modello cartaceo prevede un dato da annotare, non
 * solo la spunta: esce accanto al nome della fase nella stampa interna. */
const NOTA_FASE: Record<number, string> = { 2: "Dismetria Sx/Dx", 6: "Lotti materiali" };

export function SezioneProduzione({
  editor,
  operatori,
  occupato,
  generandoMatricola,
  onGeneraMatricola,
  onStampaAllegatoA,
}: {
  editor: EditorFascicolo;
  operatori: string[];
  occupato: boolean;
  generandoMatricola: boolean;
  onGeneraMatricola: () => void;
  onStampaAllegatoA: () => void;
}) {
  const { fascicolo, modifica, modificaSezione } = editor;
  const confirm = useConfirm();
  const { produzione: p, prescrizione } = fascicolo.contenuto;
  const [perTutte, setPerTutte] = useState("");
  const set = (patch: Partial<typeof p>) => modificaSezione("produzione", patch);
  const setFase = (numero: number, patch: Partial<FaseProduzione>) =>
    modificaSezione("produzione", (prev) => ({ fasi: prev.fasi.map((f) => (f.numero === numero ? { ...f, ...patch } : f)) }));

  const attesa = componiMatricolaAsl(p.matricolaAslProgressivo, prescrizione);
  const daAggiornare = Boolean(p.matricolaAslProgressivo && attesa && attesa !== p.matricola);
  const manca = [
    !prescrizione.autorizzazioneAslNumero?.trim() && "numero",
    !prescrizione.dataAutorizzazioneAsl && "data",
  ].filter(Boolean);
  const eseguite = p.fasi.filter((f) => f.completata).length;
  const opzioniOperatori = operatori.map((value) => ({ value }));

  async function genera() {
    // Una matricola già scritta a mano non si butta via con un tocco.
    if (p.matricola && !p.matricolaAslProgressivo) {
      const ok = await confirm({
        title: "Sostituire la matricola?",
        description: `Al posto di "${p.matricola}" viene assegnato un nuovo progressivo ASL, che non si può restituire.`,
        confirmLabel: "Genera matricola",
      });
      if (!ok) return;
    }
    onGeneraMatricola();
  }

  return (
    <>
      <Gruppo titolo="Dispositivo">
        <div className="form-grid">
          <CampoTesto
            label="Matricola"
            value={p.matricola}
            onChange={(v) => set({ matricola: v })}
            nota={
              !prescrizione.praticaAsl ? null : p.matricolaAslProgressivo && !daAggiornare ? null : manca.length > 0 ? (
                `Per generare la matricola ASL manca in Prescrizione: ${manca.join(" e ")} dell'autorizzazione.`
              ) : (
                <>
                  {daAggiornare ? (
                    <p className="fe-attenzione">Non corrisponde più all&apos;autorizzazione scritta in Prescrizione.</p>
                  ) : null}
                  <button type="button" className="btn" style={{ marginTop: 6 }} disabled={occupato} onClick={genera}>
                    {generandoMatricola ? "Un momento…" : daAggiornare ? "Aggiorna matricola (stesso progressivo)" : "Genera matricola ASL"}
                  </button>
                </>
              )
            }
          />
          <CampoTesto label="Codice" value={p.codice} onChange={(v) => set({ codice: v })} />
          <CampoTesto label="Responsabile di progetto" value={p.responsabileProgetto} onChange={(v) => set({ responsabileProgetto: v })} />
          <CampoData
            label="Data inizio lavori"
            value={p.dataInizioLavori}
            onChange={(v) => modifica((f) => conDataSincronizzata(f, "dataInizioLavori", v))}
          />
          <CampoData label="Data pronta consegna" value={p.dataProntaConsegna} onChange={(v) => set({ dataProntaConsegna: v })} />
        </div>
        <CampoNote label="Note per riesame" value={p.noteRiesame} onChange={(v) => set({ noteRiesame: v })} />
      </Gruppo>

      <Gruppo titolo={`Fasi di lavorazione (${eseguite} di ${p.fasi.length})`}>
        <p className="fe-intro">Sono già tutte segnate come eseguite: togli la spunta solo a quelle non fatte.</p>
        <div className="fe-tutte">
          <Campo id="fe-operatore-tutte" label="Operatore uguale per tutte">
            <AutocompleteInput id="fe-operatore-tutte" value={perTutte} onChange={setPerTutte} options={opzioniOperatori} />
          </Campo>
          <button
            type="button"
            className="btn"
            disabled={!perTutte.trim()}
            onClick={() => {
              const nome = perTutte.trim();
              modificaSezione("produzione", (prev) => ({ fasi: prev.fasi.map((f) => (f.operatore ? f : { ...f, operatore: nome })) }));
              setPerTutte("");
            }}
          >
            Metti dove manca
          </button>
        </div>
        <ul className="fe-fasi">
          {p.fasi.map((fase) => (
            <li key={fase.numero}>
              <label className="fe-spunta">
                <input type="checkbox" checked={fase.completata} onChange={(e) => setFase(fase.numero, { completata: e.target.checked })} />
                <span>
                  <strong>
                    {fase.numero}. {fase.nome}
                  </strong>
                  <small>{fase.controlli}</small>
                </span>
              </label>
              <div className="fe-fase-dati">
                {NOTA_FASE[fase.numero] || fase.note ? (
                  <input
                    className="fe-input"
                    aria-label={`${NOTA_FASE[fase.numero] ?? "Note"}, fase ${fase.numero}`}
                    placeholder={NOTA_FASE[fase.numero] ?? "Note"}
                    value={fase.note ?? ""}
                    onChange={(e) => setFase(fase.numero, { note: e.target.value || null })}
                  />
                ) : null}
                <div className="field fe-fase-operatore">
                  <label className="fe-nascosto" htmlFor={`fe-fase-${fase.numero}`}>
                    Operatore fase {fase.numero}
                  </label>
                  <AutocompleteInput
                    id={`fe-fase-${fase.numero}`}
                    placeholder="Operatore"
                    value={fase.operatore ?? ""}
                    onChange={(v) => setFase(fase.numero, { operatore: v || null })}
                    options={opzioniOperatori}
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </Gruppo>

      <Gruppo titolo="Controllo finale">
        <Scelta
          label="Esito"
          value={p.controlloFinale}
          options={[
            { key: "conforme", label: "Conforme" },
            { key: "non_conforme", label: "Non conforme" },
          ]}
          onChange={(v) => set({ controlloFinale: v })}
        />
        {p.controlloFinale === "non_conforme" ? (
          <CampoTesto label="Numero non conformità" value={p.nonConformitaNumero} onChange={(v) => set({ nonConformitaNumero: v })} />
        ) : null}
      </Gruppo>

      <Gruppo
        titolo="Allegato A · Flussogramma di progettazione"
        azioni={
          <button type="button" className="fe-rapido" disabled={occupato} onClick={onStampaAllegatoA}>
            Stampa a parte
          </button>
        }
      >
        <Spunta
          checked={p.includiAllegatoA}
          label="Includi l'Allegato A in fondo alla stampa interna"
          onChange={(v) => set({ includiAllegatoA: v })}
        />
        <p className="hint">Procedura aziendale fissa, uguale per ogni commessa.</p>
      </Gruppo>
    </>
  );
}

export function SezioneConsegna({ editor }: { editor: EditorFascicolo }) {
  const { fascicolo, modifica, modificaSezione } = editor;
  const { consegna: c, prescrizione } = fascicolo.contenuto;
  const set = (patch: Partial<typeof c>) => modificaSezione("consegna", patch);
  const futura = Boolean(c.dataConsegnaPrevista && c.dataConsegnaPrevista > todayIso());

  return (
    <>
      <Gruppo titolo="Appuntamenti">
        <div className="form-grid">
          <CampoData
            label="Data 1° appuntamento"
            value={c.dataPrimoAppuntamento}
            onChange={(v) => modifica((f) => conDataSincronizzata(f, "dataPrimoAppuntamento", v))}
          />
          <CampoData
            label="Data prova/consegna prevista"
            value={c.dataConsegnaPrevista}
            onChange={(v) => set({ dataConsegnaPrevista: v })}
            nota={futura ? "Da quel giorno la fascicolazione risulterà consegnata." : null}
          />
          <CampoTesto label="Luogo" value={c.luogoConsegna} onChange={(v) => set({ luogoConsegna: v })} />
          <CampoTesto label="Ora" type="time" value={c.oraConsegna} onChange={(v) => set({ oraConsegna: v })} />
          <CampoData
            label="Data follow-up (controllo a 2 mesi)"
            value={c.dataFollowUp}
            suggerimento={c.dataConsegnaPrevista ? { testo: "+2 mesi", data: piuMesiIso(c.dataConsegnaPrevista, 2) } : null}
            onChange={(v) => set({ dataFollowUp: v })}
          />
        </div>
      </Gruppo>

      {prescrizione.praticaAsl ? (
        <Gruppo titolo="Comunicazione di avvenuta consegna (ASL/SSN)">
          <div className="form-grid">
            <CampoTesto
              label="Destinatario (Spett.le)"
              value={c.comunicazioneAslDestinatario}
              onChange={(v) => set({ comunicazioneAslDestinatario: v })}
            />
            {prescrizione.autorizzazioneAslNumero?.trim() ? (
              <CampoTesto
                label="Numero pratica"
                value={prescrizione.autorizzazioneAslNumero}
                onChange={() => {}}
                disabled
                nota="Si scrive una volta sola, in Prescrizione."
              />
            ) : null}
          </div>
        </Gruppo>
      ) : null}

      <p className="hint">Istruzioni per l&apos;uso e garanzia sono un testo standard: escono da sole nelle stampe.</p>
    </>
  );
}

export function SezioneControlli({ editor, occupato, onStampa }: { editor: EditorFascicolo; occupato: boolean; onStampa: () => void }) {
  const { fascicolo, modificaSezione } = editor;
  const confirm = useConfirm();
  const visite = [...fascicolo.contenuto.consegna.visiteControllo].sort((a, b) => a.numero - b.numero);

  const setVisita = (numero: number, patch: Partial<VisitaControllo>) =>
    modificaSezione("consegna", (prev) => ({
      visiteControllo: prev.visiteControllo.map((v) => (v.numero === numero ? { ...v, ...patch } : v)),
    }));

  // Numero libero (1ª, 2ª, 3ª...): si aggiungono quando servono davvero.
  const aggiungi = () =>
    modificaSezione("consegna", ({ visiteControllo: v }) => ({
      visiteControllo: [...v, { numero: Math.max(0, ...v.map((x) => x.numero)) + 1, data: todayIso(), nota: null }],
    }));

  async function rimuovi(v: VisitaControllo) {
    if (v.nota) {
      const ok = await confirm({
        title: `Rimuovere la ${v.numero}ª visita?`,
        description: "La nota del tecnico scritta per questa visita va persa.",
        confirmLabel: "Rimuovi",
        tone: "danger",
      });
      if (!ok) return;
    }
    modificaSezione("consegna", (prev) => ({ visiteControllo: prev.visiteControllo.filter((x) => x.numero !== v.numero) }));
  }

  return (
    <Gruppo
      titolo="Visite dopo la consegna"
      azioni={
        visite.length > 0 ? (
          <button type="button" className="fe-rapido" disabled={occupato} onClick={onStampa}>
            <span className="btn-icon">
              <IconStampa />
            </span>
            Stampa visite
          </button>
        ) : null
      }
    >
      {visite.length === 0 ? (
        <p className="empty">
          <b>Nessuna visita registrata</b>
          Aggiungila quando il cliente torna per un controllo.
        </p>
      ) : (
        <ol className="fe-visite">
          {visite.map((v) => (
            <li key={v.numero}>
              <div className="fe-visita-testa">
                <strong>{v.numero}ª visita</strong>
                <button type="button" className="fe-rimuovi" aria-label={`Rimuovi la ${v.numero}ª visita`} onClick={() => rimuovi(v)}>
                  Rimuovi
                </button>
              </div>
              <CampoData label="Data" value={v.data} onChange={(d) => setVisita(v.numero, { data: d })} />
              <CampoNote label="Nota del tecnico" value={v.nota} onChange={(nota) => setVisita(v.numero, { nota })} />
            </li>
          ))}
        </ol>
      )}
      <button type="button" className="btn" onClick={aggiungi}>
        + Aggiungi visita
      </button>
    </Gruppo>
  );
}
