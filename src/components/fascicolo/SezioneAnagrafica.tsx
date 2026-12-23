"use client";

import Link from "next/link";
import type { ClientRecord } from "@/lib/clients";
import { CODICE_FISCALE_LUNGHEZZA, codiceFiscaleAvviso } from "@/lib/codice-fiscale";
import { AutocompleteInput } from "../AutocompleteInput";
import { Campo, CampoData, CampoTesto, Gruppo } from "./campi";
import type { EditorFascicolo } from "./useFascicolo";

export const CAMPI_ANAGRAFICA = [
  "codiceFiscale",
  "dataNascita",
  "luogoNascita",
  "indirizzo",
  "cap",
  "localita",
  "provincia",
  "telefono",
  "cellulare",
  "email",
] as const satisfies readonly (keyof ClientRecord)[];

export type PatchAnagrafica = Partial<Pick<ClientRecord, (typeof CAMPI_ANAGRAFICA)[number]>>;

/** "trovato": scheda cliente letta. "assente": in anagrafica non c'è più.
 * "non_letto": Google non ha risposto, i campi vuoti non vogliono dire niente. */
export type StatoCliente = "trovato" | "assente" | "non_letto";

const stesso = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

export function SezioneAnagrafica({
  editor,
  cliente,
  statoCliente,
  daSalvare,
  salvando,
  onCliente,
  onSalva,
  commesse,
  operatori,
}: {
  editor: EditorFascicolo;
  cliente: ClientRecord;
  statoCliente: StatoCliente;
  daSalvare: boolean;
  salvando: boolean;
  onCliente: (patch: PatchAnagrafica) => void;
  onSalva: () => void;
  commesse: { numero: string; cliente: string }[];
  operatori: string[];
}) {
  const { fascicolo, modifica } = editor;
  const sue = commesse.filter((c) => stesso(c.cliente, cliente.nome));
  const collegata = commesse.find((c) => c.numero === fascicolo.commessa);

  return (
    <>
      <Gruppo
        titolo={cliente.nome}
        azioni={
          statoCliente === "trovato" ? (
            <Link href={`/clienti/${encodeURIComponent(cliente.nome)}`} className="fe-link">
              Scheda cliente completa →
            </Link>
          ) : null
        }
      >
        {statoCliente === "trovato" ? (
          <>
            <p className="fe-intro">Sono i dati dell&apos;anagrafica clienti: correggendoli qui si aggiornano ovunque.</p>
            <div className="form-grid">
              <CampoTesto
                label="Codice fiscale"
                value={cliente.codiceFiscale}
                maxLength={CODICE_FISCALE_LUNGHEZZA}
                autoCapitalize="characters"
                spellCheck={false}
                onChange={(v) => onCliente({ codiceFiscale: v?.toUpperCase().replace(/\s/g, "") || null })}
                nota={codiceFiscaleAvviso(cliente.codiceFiscale)}
              />
              <CampoData label="Data di nascita" value={cliente.dataNascita} suggerimento={null} onChange={(v) => onCliente({ dataNascita: v })} />
              <CampoTesto label="Luogo di nascita" value={cliente.luogoNascita} onChange={(v) => onCliente({ luogoNascita: v })} />
              <CampoTesto label="Indirizzo" value={cliente.indirizzo} onChange={(v) => onCliente({ indirizzo: v })} />
              <CampoTesto label="Comune" value={cliente.localita} onChange={(v) => onCliente({ localita: v })} />
              <div className="fe-coppia">
                <CampoTesto label="CAP" value={cliente.cap} inputMode="numeric" maxLength={5} onChange={(v) => onCliente({ cap: v })} />
                <CampoTesto
                  label="Provincia"
                  value={cliente.provincia}
                  autoCapitalize="characters"
                  placeholder="FI"
                  onChange={(v) => onCliente({ provincia: v })}
                />
              </div>
              <CampoTesto label="Telefono" type="tel" value={cliente.telefono} onChange={(v) => onCliente({ telefono: v })} />
              <CampoTesto label="Cellulare" type="tel" value={cliente.cellulare} onChange={(v) => onCliente({ cellulare: v })} />
              <CampoTesto label="Email" type="email" largo value={cliente.email} onChange={(v) => onCliente({ email: v })} />
            </div>
            {daSalvare ? (
              <div className="fe-anagrafica-salva">
                <span>Hai modificato l&apos;anagrafica del cliente.</span>
                <button type="button" className="btn primary" disabled={salvando} onClick={onSalva}>
                  {salvando ? "Salvataggio…" : "Salva anagrafica"}
                </button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="banner error" role="alert">
            {statoCliente === "assente"
              ? "Questo cliente non è più in anagrafica: nelle stampe indirizzo, recapiti e data di nascita usciranno vuoti. Ricrealo in Clienti con lo stesso identico nome e i dati torneranno collegati."
              : "In questo momento non riesco a leggere l'anagrafica clienti: ricarica la pagina tra qualche secondo. La fascicolazione si può comunque compilare."}
          </div>
        )}
      </Gruppo>

      <Gruppo titolo="Dati fascicolazione">
        <div className="form-grid">
          <CampoTesto
            label="Tipo dispositivo"
            value={fascicolo.tipoDispositivo}
            onChange={(v) => modifica((f) => ({ ...f, tipoDispositivo: v ?? "" }))}
          />
          <Campo id="fe-operatore" label="Operatore">
            <AutocompleteInput
              id="fe-operatore"
              value={fascicolo.operatore ?? ""}
              onChange={(v) => modifica((f) => ({ ...f, operatore: v || null }))}
              options={operatori.map((value) => ({ value }))}
            />
          </Campo>
          <Campo
            id="fe-commessa"
            label="Commessa collegata"
            nota={
              collegata && !stesso(collegata.cliente, cliente.nome) ? (
                <span className="fe-attenzione">
                  Attenzione: la commessa {collegata.numero} è intestata a {collegata.cliente}.
                </span>
              ) : sue.length > 0 && !fascicolo.commessa ? (
                <span className="fe-suggerimenti">
                  Commesse di questo cliente:
                  {sue.slice(-4).map((c) => (
                    <button
                      key={c.numero}
                      type="button"
                      className="fe-rapido"
                      onClick={() => modifica((f) => ({ ...f, commessa: c.numero }))}
                    >
                      {c.numero}
                    </button>
                  ))}
                </span>
              ) : (
                "Facoltativa: cerca per numero o per cliente."
              )
            }
          >
            <AutocompleteInput
              id="fe-commessa"
              value={fascicolo.commessa ?? ""}
              onChange={(v) => modifica((f) => ({ ...f, commessa: v || null }))}
              options={commesse.map((c) => ({ value: c.numero, sublabel: c.cliente }))}
            />
          </Campo>
        </div>
      </Gruppo>
    </>
  );
}
