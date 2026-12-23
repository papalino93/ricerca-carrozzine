import type { ClientRecord } from "./clients";
import { foldText, phoneDigits } from "./client-names";
import { matchesQuery } from "./search-match";

interface VoceIndice {
  client: ClientRecord;
  nome: string;
  parole: string[];
  telefoni: string[];
  /** Codice fiscale, email, tessera, comune: cercabili ma meno importanti del nome. */
  altro: string;
}

/** Prepara una volta sola i testi su cui cercare, così ogni tasto premuto
 * non rifà la pulizia di accenti e numeri per tutta l'anagrafica. */
export function buildClientIndex(clients: ClientRecord[]): VoceIndice[] {
  return clients.map((client) => {
    // Cognome e nome separati possono essere più precisi del nome grezzo
    // (es. corretti dopo): si cerca su entrambi.
    const nome = foldText(client.nome);
    return {
      client,
      nome,
      parole: foldText([client.nome, client.cognome, client.nomeProprio].filter(Boolean).join(" ")).split(" "),
      telefoni: [phoneDigits(client.telefono), phoneDigits(client.cellulare)].filter(Boolean),
      altro: [client.codiceFiscale, client.email, client.fidelity, client.localita]
        .filter(Boolean)
        .map((s) => `${(s as string).toLowerCase()} ${foldText(s as string)}`)
        .join(" "),
    };
  });
}

/** Peso di una parola cercata su un cliente: 0 è la corrispondenza migliore,
 * null nessuna corrispondenza. */
function pesoParola(voce: VoceIndice, parola: string): number | null {
  // Cercando "rossi": prima ROSSI Mario, poi DE ROSSI Anna, poi ROSSINI Luca.
  if (voce.parole[0] === parola) return 0;
  if (voce.parole.includes(parola)) return 0.3;
  if (voce.parole.some((p) => p.startsWith(parola))) return 0.6;
  if (parola.length >= 2 && voce.nome.includes(parola)) return 1;
  if (/^\d{3,}$/.test(parola) && voce.telefoni.some((t) => t.includes(parola))) return 2;
  if (parola.length >= 2 && voce.altro.includes(parola)) return 3;
  return null;
}

/**
 * Ricerca clienti per nome (in qualunque ordine, senza badare ad accenti e
 * apostrofi), telefono (con o senza spazi e prefisso), codice fiscale, email,
 * tessera o comune. I risultati più pertinenti vengono prima; a parità resta
 * l'ordine ricevuto.
 *
 * I refusi si tollerano solo se la ricerca precisa non trova niente:
 * mescolarli ai risultati veri faceva comparire "Rossini" fra i "Rossi" anche
 * quando il cliente giusto c'era.
 */
export function searchClients(
  indice: VoceIndice[],
  query: string
): { risultati: ClientRecord[]; approssimata: boolean } {
  const q = foldText(query);
  if (!q) return { risultati: indice.map((v) => v.client), approssimata: false };

  const trovati: { client: ClientRecord; peso: number }[] = [];
  const cifre = /^[\d\s+./()-]+$/.test(query.trim()) ? phoneDigits(query) : "";
  const parole = q.split(" ");
  for (const voce of indice) {
    if (cifre.length >= 3 && voce.telefoni.some((t) => t.includes(cifre))) {
      trovati.push({ client: voce.client, peso: 0 });
      continue;
    }
    if (voce.nome === q) {
      trovati.push({ client: voce.client, peso: -1 });
      continue;
    }
    // Email e tessere contengono punteggiatura che foldText separa in parole:
    // "mc-000123" va trovata anche scritta per intero.
    let peso = 0;
    for (const parola of parole) {
      const p = pesoParola(voce, parola);
      if (p == null) {
        peso = Infinity;
        break;
      }
      peso = Math.max(peso, p);
    }
    if (peso !== Infinity) trovati.push({ client: voce.client, peso });
  }
  if (trovati.length > 0) {
    return { risultati: trovati.sort((a, b) => a.peso - b.peso).map((t) => t.client), approssimata: false };
  }
  const vicini = indice.filter((v) => matchesQuery(v.parole.join(" "), q)).map((v) => v.client);
  return { risultati: vicini, approssimata: vicini.length > 0 };
}
