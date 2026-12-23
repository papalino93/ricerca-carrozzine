import "server-only";
import { listClients } from "@/lib/clients";
import { getSettings } from "@/lib/settings";
import { toFidelityClient, type FidelityClient, type FidelityRegole } from "@/lib/fidelity-types";

export interface FidelityData {
  /** null = foglio non raggiungibile: va detto, non mostrato come "nessun
   * cliente" (farebbe credere che i punti siano spariti). */
  clients: FidelityClient[] | null;
  /** null = regole non lette: senza, la pagina non calcola punti né premi
   * con i valori predefiniti, che potrebbero non essere quelli del negozio. */
  regole: FidelityRegole | null;
  /** Il modulo da firmare contiene ancora le note "[Testo segnaposto…]". */
  testiDaVerificare: boolean;
}

/** Dati comuni alle due pagine Fidelity (banco e amministrazione). */
export async function loadFidelity(): Promise<FidelityData> {
  const [clients, settings] = await Promise.all([
    listClients().catch((err) => {
      console.error("Fidelity: anagrafica non letta:", (err as Error).message);
      return null;
    }),
    getSettings().catch((err) => {
      console.error("Fidelity: impostazioni non lette:", (err as Error).message);
      return null;
    }),
  ]);
  return {
    clients: clients?.map(toFidelityClient) ?? null,
    regole: settings
      ? {
          puntiPerEuro: settings.puntiPerEuro,
          sogliaPremioPunti: settings.sogliaPremioPunti,
          sogliaPremioEuro: settings.sogliaPremioEuro,
        }
      : null,
    testiDaVerificare: settings
      ? /\[testo segnaposto/i.test(settings.regolamentoFedelta + settings.informativaPrivacyFedelta)
      : false,
  };
}
