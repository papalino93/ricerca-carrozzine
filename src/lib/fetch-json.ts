/** Emesso su `window` quando una chiamata scopre che la sessione è scaduta:
 * lo ascolta SessioneScaduta.tsx, che propone di rientrare da un'altra
 * scheda senza perdere quello che si stava scrivendo in questa. */
export const SESSIONE_SCADUTA_EVENT = "mc:sessione-scaduta";

const SESSIONE_SCADUTA =
  "Sessione scaduta: l'operazione non è stata eseguita. Quello che hai scritto è ancora qui: accedi di nuovo da un'altra scheda, poi torna e riprova.";

/**
 * Legge il corpo JSON di una risposta senza mai mostrare errori tecnici.
 *
 * Perché serve: il codice chiamante faceva `await res.json()` PRIMA di
 * controllare `res.ok`. Quando la risposta non è JSON — una foto scattata
 * col telefono che supera il limite di 4,5 MB del server restituisce un 413
 * testuale, e così fanno i 504 e le pagine di errore della piattaforma —
 * `res.json()` lanciava un `SyntaxError` e l'utente vedeva a schermo
 * "Unexpected token" invece di "immagine troppo grande".
 *
 * Qui la risposta di errore illeggibile diventa un `{ error }` con un
 * messaggio in italiano scelto in base al codice di stato, così i chiamanti
 * possono continuare a usare il loro `body.error` senza modifiche.
 *
 * Lancia in un solo caso: risposta "riuscita" (2xx) ma illeggibile, come la
 * pagina di accesso di una rete Wi-Fi pubblica o un download interrotto a
 * metà. Restituire `{ error }` lì non bastava: `res.ok` è vero, il chiamante
 * proseguiva come se fosse andato tutto bene e faceva cadere la pagina
 * leggendo un elenco che non c'è. L'eccezione finisce nel suo `catch`, lo
 * stesso che già gestisce la rete assente.
 */
// Il tipo di ritorno resta `any` come quello di `res.json()`: questo helper
// serve a leggere senza sorprese, non a tipizzare le risposte, e i
// chiamanti leggono campi diversi (devices, categories, photos, users...).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readJson(res: Response): Promise<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // Resta null: sotto diventa un messaggio adatto al codice di stato.
  }

  if (res.ok) {
    if (body === null) {
      throw new Error(
        "La risposta del server è arrivata incompleta. Ricarica la pagina e controlla prima di ripetere l'operazione."
      );
    }
    return body;
  }

  const errore = typeof body?.error === "string" ? body.error.trim() : "";
  // Solo il 401 del controllo di sessione: "password non corretta" e
  // "codice non valido" sono anch'essi 401, ma hanno un messaggio proprio.
  if (res.status === 401 && (!errore || /^Sessione scaduta/i.test(errore))) {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSIONE_SCADUTA_EVENT));
    return { ...body, error: SESSIONE_SCADUTA };
  }
  return { ...body, error: errore ? traduciErrore(errore) : messageForStatus(res.status) };
}

function messageForStatus(status: number): string {
  if (status === 413) {
    return "File troppo grande: se è una foto scattala a risoluzione inferiore, altrimenti scegline uno più leggero.";
  }
  if (status === 403) {
    return "Operazione non consentita.";
  }
  if (status === 404) {
    return "Elemento non trovato: forse è stato eliminato da un'altra postazione. Ricarica la pagina.";
  }
  if (status === 429) {
    return "Troppe richieste in questo momento: aspetta un minuto e riprova.";
  }
  if (status === 504 || status === 408) {
    return "Il server ci ha messo troppo a rispondere. L'operazione potrebbe essere stata salvata comunque: ricarica la pagina e controlla prima di ripeterla.";
  }
  if (status >= 500) {
    return "Errore del server: riprova tra qualche istante.";
  }
  return `Risposta non valida dal server (codice ${status}).`;
}

/**
 * Le API restituiscono spesso il messaggio originale dell'errore, che quando
 * viene da Google o da Node è in inglese e tecnico. Qui si traducono i casi
 * riconoscibili; tutto il resto — cioè i messaggi già scritti in italiano dal
 * gestionale — passa invariato.
 */
function traduciErrore(messaggio: string): string {
  if (/quota exceeded|rate limit|resource_exhausted|too many requests/i.test(messaggio)) {
    return "Google Sheets sta ricevendo troppe richieste: aspetta un minuto e riprova.";
  }
  if (
    /ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|premature close|timeout of \d+|backend error|internal error encountered|service is currently unavailable/i.test(
      messaggio
    )
  ) {
    return "Google non ha risposto in tempo. Ricarica la pagina e controlla prima di ripetere l'operazione.";
  }
  if (/caller does not have permission|insufficient permission|invalid_grant|invalid jwt/i.test(messaggio)) {
    return "Il gestionale non riesce ad accedere al foglio Google: avvisa chi se ne occupa.";
  }
  if (erroreTecnico(messaggio)) {
    return "Si è verificato un errore imprevisto: ricarica la pagina e riprova.";
  }
  return messaggio;
}

function erroreTecnico(messaggio: string): boolean {
  return /unexpected (token|end|non-whitespace)|is not valid json|cannot read propert|cannot destructure|is not a function|is not defined|is not iterable|undefined is not|null is not|maximum call stack|invalid time value/i.test(
    messaggio
  );
}

/**
 * Messaggio leggibile per un errore di rete (fetch che rifiuta prima ancora
 * di ricevere una risposta): senza questo l'utente legge "Failed to fetch",
 * che è l'errore più probabile lavorando da telefono in magazzino.
 *
 * Se la connessione cade a metà non si può sapere se il server abbia fatto
 * in tempo a salvare: dirlo "NON salvato" con certezza porterebbe a ripetere
 * un noleggio o una commessa già registrati. Lo si afferma solo quando il
 * dispositivo è davvero senza rete.
 */
export function networkErrorMessage(err: unknown): string {
  const nome = (err as Error)?.name ?? "";
  const msg = (err as Error)?.message ?? "";

  if (nome === "TimeoutError" || nome === "AbortError") {
    return "Il server ci sta mettendo troppo. L'operazione potrebbe essere stata salvata comunque: ricarica la pagina e controlla prima di ripeterla.";
  }
  // Un fetch fallito è sempre un TypeError, ma il testo cambia da browser a
  // browser (Safari lo scrive perfino nella lingua del telefono): si
  // riconosce per esclusione, scartando gli errori di programmazione.
  if (nome === "TypeError" && !erroreTecnico(msg)) {
    return typeof navigator !== "undefined" && navigator.onLine === false
      ? "Connessione assente: la modifica non risulta salvata. Quello che hai scritto è ancora qui: riprova quando torna la rete."
      : "Il server non è raggiungibile: la modifica potrebbe non essere stata salvata. Controlla la rete e verifica prima di ripeterla.";
  }
  return msg ? traduciErrore(msg) : "Operazione non riuscita";
}
