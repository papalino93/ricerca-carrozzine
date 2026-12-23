// Validazione morbida del codice fiscale: produce solo avvisi, non blocca
// mai. Un CF errato può comunque essere quello reale del cliente (letto male
// su un documento, un caso limite non gestito) — bloccare il salvataggio
// sarebbe peggio che avvisare soltanto.
export const CODICE_FISCALE_LUNGHEZZA = 16;

// Le cifre possono essere sostituite da lettere (LMNPQRSTUV) quando due
// persone avrebbero lo stesso codice: è un codice valido, non un errore.
const CIFRA = "[0-9LMNPQRSTUV]";
const FORMATO = new RegExp(
  `^[A-Z]{6}${CIFRA}{2}[ABCDEHLMPRST]${CIFRA}{2}[A-Z]${CIFRA}{3}[A-Z]$`
);
const MESI = "ABCDEHLMPRST";
const OMOCODIA = "LMNPQRSTUV";
// Valori ufficiali dei caratteri in posizione dispari (DM 23/12/1976),
// uguali per 0-9 e A-J.
const DISPARI = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];

/** Toglie spazi e trattini (un CF copiato da un documento spesso li ha). */
export function pulisciCodiceFiscale(cf: string | null | undefined): string {
  return (cf ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

function letteraControllo(cf15: string): string {
  let somma = 0;
  for (let i = 0; i < 15; i++) {
    const ch = cf15.charCodeAt(i);
    const valore = ch < 65 ? ch - 48 : ch - 65;
    somma += i % 2 === 0 ? DISPARI[valore] : valore;
  }
  return String.fromCharCode(65 + (somma % 26));
}

export function codiceFiscaleAvviso(cf: string | null | undefined): string | null {
  const v = pulisciCodiceFiscale(cf);
  if (!v) return null;
  // Undici cifre: ditte, RSA, associazioni usano la partita IVA.
  if (/^\d{11}$/.test(v)) return null;
  if (v.length !== CODICE_FISCALE_LUNGHEZZA) {
    return `Il codice fiscale di una persona fisica ha 16 caratteri (qui ${v.length}).`;
  }
  if (!FORMATO.test(v)) {
    return "Ricontrolla il codice fiscale: c'è una lettera o una cifra fuori posto.";
  }
  if (letteraControllo(v.slice(0, 15)) !== v[15]) {
    return "Ricontrolla il codice fiscale: l'ultima lettera non corrisponde al resto, probabilmente c'è un errore di battitura.";
  }
  return null;
}

/** Data di nascita (AAAA-MM-GG) scritta dentro un codice fiscale valido, o
 * null. Il CF riporta solo le ultime due cifre dell'anno: si sceglie il
 * secolo più recente possibile, quindi per un ultracentenario va corretta —
 * per questo la si propone e basta, non la si scrive da soli. */
export function dataNascitaDaCodiceFiscale(cf: string | null | undefined, oggi: string): string | null {
  const v = pulisciCodiceFiscale(cf);
  if (v.length !== CODICE_FISCALE_LUNGHEZZA || codiceFiscaleAvviso(v)) return null;
  const cifre = (s: string) =>
    Number(s.replace(/[A-Z]/g, (c) => String(OMOCODIA.indexOf(c))));
  const mese = String(MESI.indexOf(v[8]) + 1).padStart(2, "0");
  const g = cifre(v.slice(9, 11));
  const giorno = String(g > 40 ? g - 40 : g).padStart(2, "0");
  const anno = String(cifre(v.slice(6, 8))).padStart(2, "0");
  for (const secolo of ["20", "19"]) {
    const iso = `${secolo}${anno}-${mese}-${giorno}`;
    const d = new Date(`${iso}T00:00:00Z`);
    const esiste = !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
    if (esiste && iso <= oggi) return iso;
  }
  return null;
}

/** Avviso se la data di nascita scritta non è quella contenuta nel codice
 * fiscale (il secolo non si confronta: il CF non lo dice). */
export function dataNascitaAvviso(
  cf: string | null | undefined,
  dataNascita: string,
  oggi: string
): string | null {
  const attesa = dataNascitaDaCodiceFiscale(cf, oggi);
  if (!attesa || !/^\d{4}-\d{2}-\d{2}$/.test(dataNascita)) return null;
  return attesa.slice(2) === dataNascita.slice(2)
    ? null
    : "La data di nascita non corrisponde a quella del codice fiscale: ricontrolla uno dei due.";
}
