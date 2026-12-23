/** Forma con cui si confrontano due testi nella ricerca: minuscole, senza
 * accenti né apostrofi. Al banco si scrive "niccolo", "dangelo" o "societa"
 * — spesso da telefono, dove l'accento costa una pressione lunga — e il
 * nome in anagrafica è "Niccolò", "D'Angelo", "Società". */
export function normalizzaTesto(testo: string): string {
  const s = testo.toLowerCase().replace(/['’‘`´]/g, "");
  // Il grosso dei testi non ha accenti: la scomposizione Unicode, che è la
  // parte costosa, si fa solo quando serve.
  return /[^\u0000-\u007f]/.test(s) ? s.normalize("NFD").replace(/\p{M}/gu, "") : s;
}

/** Entro `max` errori di battitura? Distanza di Levenshtein che si ferma
 * appena il limite è superato: gira su ogni parola a ogni tasto premuto. */
function entroDistanza(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const riga = [i];
    let minimo = i;
    for (let j = 1; j <= b.length; j++) {
      const v =
        a[i - 1] === b[j - 1] ? prev[j - 1] : 1 + Math.min(prev[j], riga[j - 1], prev[j - 1]);
      riga.push(v);
      if (v < minimo) minimo = v;
    }
    if (minimo > max) return false;
    prev = riga;
  }
  return prev[b.length] <= max;
}

/** Le cifre di una ricerca che ha l'aria di un numero di telefono
 * ("055 730 11 22", "+39 333-1234567"), oppure null. */
function cifreTelefono(query: string): string | null {
  if (!/^[\d\s+./-]+$/.test(query)) return null;
  const cifre = query.replace(/^\s*(\+|00)39/, "").replace(/\D/g, "");
  return cifre.length >= 6 ? cifre : null;
}

const parole = (s: string) => s.split(/\s+/).filter(Boolean);

function contiene(haystack: string, query: string): boolean {
  if (haystack.includes(query)) return true;
  if (parole(query).every((t) => haystack.includes(t))) return true;
  // Lo stesso numero si trova scritto con e senza spazi: si confrontano le
  // sole cifre, unendo quelle separate da spazi, punti o trattini.
  const cifre = cifreTelefono(query);
  return cifre !== null && haystack.replace(/(\d)[\s./-]+(?=\d)/g, "$1").includes(cifre);
}

function somiglia(haystack: string, query: string): boolean {
  const hTokens = parole(haystack);
  return parole(query).every((qt) => {
    if (haystack.includes(qt)) return true;
    // Mai tolleranza sui numeri: chi cerca la scheda 1042 non vuole la 1043.
    if (qt.length < 4 || /\d/.test(qt)) return false;
    const max = qt.length > 6 ? 2 : 1;
    return hTokens.some((ht) => entroDistanza(ht, qt, max));
  });
}

// Un match esatto (substring) vince sempre; per parole di almeno 4 lettere
// si accetta anche una piccola distanza di edit, per tollerare refusi (es.
// "betatx" trova "BETATEX") senza dare troppi falsi positivi su query
// corte. Condivisa fra tutte le caselle di ricerca del gestionale.
export function matchesQuery(haystack: string, query: string): boolean {
  const q = normalizzaTesto(query).trim();
  if (!q) return true;
  const h = normalizzaTesto(haystack);
  return contiene(h, q) || somiglia(h, q);
}

/** Un record già pronto per essere cercato: normalizzare migliaia di nomi a
 * ogni tasto premuto si sentirebbe, su un tablet; farlo una volta sola no. */
export interface TestoRicerca {
  principale: string;
  parolePrincipali: string[];
  tutto: string;
  paroleTutte: string[];
  telefoni: string;
}

/** `principale` è ciò che identifica il record (codice, numero o nome),
 * `altro` il resto del testo cercabile. I telefoni stanno a parte perché
 * contano solo da quattro cifre in su: "7" è contenuto in quasi tutti. */
export function preparaRicerca(principale: string, altro = "", telefoni = ""): TestoRicerca {
  const p = normalizzaTesto(principale);
  const tutto = `${p} ${normalizzaTesto(altro)}`;
  return {
    principale: p,
    parolePrincipali: parole(p),
    tutto,
    paroleTutte: parole(tutto),
    telefoni: telefoni.replace(/\D/g, ""),
  };
}

/**
 * Quanto un record risponde alla ricerca: più basso è, meglio è; null se non
 * c'entra. Serve alla ricerca della home, che mette insieme archivi diversi:
 * scrivendo "7" la commessa n. 7 deve venire prima dell'ausilio 107, e
 * "rossi" deve dare Anna Rossi prima di Paola Rossini.
 */
export function rangoRicerca(t: TestoRicerca, query: string): number | null {
  const q = normalizzaTesto(query).trim();
  if (!q) return null;
  if (t.principale === q) return 0;
  const tokens = parole(q);
  if (tokens.every((x) => t.parolePrincipali.includes(x))) return 1;
  if (tokens.every((x) => t.parolePrincipali.some((w) => w.startsWith(x)))) return 2;
  if (tokens.every((x) => t.paroleTutte.some((w) => w.startsWith(x)))) return 3;
  if (tokens.every((x) => t.tutto.includes(x))) return 4;
  if (/^[\d\s+./-]+$/.test(q)) {
    const cifre = q.replace(/^(\+|00)39/, "").replace(/\D/g, "");
    if (cifre.length >= 4 && t.telefoni.includes(cifre)) return 4;
  }
  return null;
}

/** Il record somiglia alla ricerca a meno di un refuso? Da provare solo
 * quando nessun record la contiene davvero. */
export function somigliaRicerca(t: TestoRicerca, query: string): boolean {
  return somiglia(t.tutto, normalizzaTesto(query).trim());
}
