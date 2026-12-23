// Utilità di date condivise tra client e server (niente "server-only": la
// importano sia componenti client come DeviceDetailModal sia moduli server
// come devices.ts), un solo posto dove correggerle.
//
// Tutto ragiona nel fuso di Scandicci (Europe/Rome), non in quello del
// server (che gira su UTC) né in quello del dispositivo di chi guarda.

// "en-CA" scrive le date come yyyy-mm-dd: dà la data ISO "locale" di un
// istante senza fare a mano i conti con l'ora legale.
const isoDayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" });

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_AL_GIORNO = 86_400_000;

/** "Oggi" nel fuso di Scandicci, non quello del server (che gira su UTC):
 * fra mezzanotte e le due di notte l'ora italiana è già il giorno dopo di
 * quella UTC. Senza questo, un noleggio o una commessa aperti in quella
 * finestra finivano datati ieri invece che oggi. */
export function todayIso(): string {
  return isoDayFmt.format(new Date());
}

/** true se la stringa è una data yyyy-mm-dd che esiste davvero (niente 31/02). */
export function isIsoDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Somma giorni a una data ISO yyyy-mm-dd, per le scelte rapide "+30/60/90 giorni".
 * Con una data inesistente lancia un errore leggibile (prima usciva un
 * "Invalid time value" in inglese): chi la chiama sta per salvare, quindi
 * non deve proseguire con una data sbagliata. */
export function addDaysIso(iso: string, days: number): string {
  if (!isIsoDay(iso)) throw new Error(`Data non valida: "${iso}".`);
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Giorni interi da una data yyyy-mm-dd a un'altra (negativi se la seconda
 * viene prima), senza che il cambio dell'ora legale ne faccia perdere uno.
 * null se una delle due non è una data leggibile. */
export function daysBetweenIso(da: string, a: string): number | null {
  if (!isIsoDay(da) || !isIsoDay(a)) return null;
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${da}T00:00:00Z`)) / MS_AL_GIORNO);
}

/** Data (yyyy-mm-dd) nel fuso di Scandicci di un timestamp ISO completo con
 * ora (es. "2026-08-28T00:40:00.000Z"), per confrontarla con un filtro
 * "dal/al" scelto con un `<input type="date">`. Un semplice `.slice(0, 10)`
 * userebbe la data UTC del timestamp: stesso problema di todayIso, un
 * fascicolo creato fra mezzanotte e le due di notte italiane (quando in UTC
 * è ancora "ieri") risulterebbe filtrabile sul giorno sbagliato.
 *
 * Una cella del foglio vuota o scritta a mano non deve far cadere la pagina
 * intera con un RangeError: tornano i suoi primi 10 caratteri. */
export function localDateFromIso(iso: string): string {
  if (!iso || ISO_DAY.test(iso)) return iso ?? "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return isoDayFmt.format(d);
}

/** "28/08/2026" da "2026-08-28" o da un timestamp completo (convertito prima
 * nel giorno di Scandicci). Un valore illeggibile torna com'è: meglio il
 * dato grezzo del foglio che una cella vuota o "Invalid Date". */
export function formatDateIt(iso: string | null | undefined): string {
  if (!iso) return "";
  const m = ISO_DAY.exec(localDateFromIso(iso));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}
