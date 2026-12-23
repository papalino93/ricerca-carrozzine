import type { ClientRecord } from "./clients";
import { matchesQuery } from "./search-match";

// Tipi e calcoli della pagina Fidelity, usati sia dal server sia dal
// browser: niente "server-only" qui dentro.

/** Solo ciò che serve al banco per riconoscere la persona e muovere i punti:
 * il resto dell'anagrafica (codice fiscale, nascita, indirizzo) non ha
 * motivo di essere spedito al browser da questa pagina. */
export interface FidelityClient {
  nome: string;
  fidelity: string | null;
  punti: number;
  telefono: string | null;
  cellulare: string | null;
}

/** Regole impostate dal titolare in Impostazioni → Fidelity. */
export interface FidelityRegole {
  puntiPerEuro: number;
  sogliaPremioPunti: number;
  sogliaPremioEuro: number;
}

export function toFidelityClient(c: ClientRecord): FidelityClient {
  return {
    nome: c.nome,
    fidelity: c.fidelity,
    punti: c.punti,
    telefono: c.telefono,
    cellulare: c.cellulare,
  };
}

/** Stesso arrotondamento per difetto dell'accredito automatico delle
 * commesse (vedi commesse.ts): la stessa spesa deve dare gli stessi punti
 * da qualunque parte passi. */
export function puntiPerSpesa(euro: number, puntiPerEuro: number): number {
  return Math.floor(euro * puntiPerEuro);
}

export function premioRaggiunto(punti: number, regole: FidelityRegole | null): boolean {
  return Boolean(regole && regole.sogliaPremioPunti > 0 && punti >= regole.sogliaPremioPunti);
}

// "always": in italiano Intl scriverebbe "1250" ma "12.500", due stili
// diversi nella stessa colonna.
const FMT_PUNTI = new Intl.NumberFormat("it-IT", { useGrouping: "always" });

export function fmtPunti(n: number): string {
  return FMT_PUNTI.format(n);
}

export function puntiLabel(n: number): string {
  return `${fmtPunti(n)} ${n === 1 ? "punto" : "punti"}`;
}

export function fmtEuro(n: number): string {
  return `${n.toFixed(2).replace(".", ",")} €`;
}

/** Minuscole, senza accenti, apostrofi come spazi: al banco si scrive
 * "nicolo d angelo" e si deve trovare "D'ANGELO Niccolò". */
function semplifica(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const soloCifre = (s: string | null) => (s ?? "").replace(/\D/g, "");
const senzaZeri = (s: string) => s.replace(/^0+/, "");

/** Vero se la ricerca è proprio il numero di questa tessera, anche scritto
 * senza "MC-" e senza gli zeri davanti ("12" per MC-000012). */
export function tesseraEsatta(c: FidelityClient, query: string): boolean {
  if (!c.fidelity) return false;
  const q = query.replace(/\s/g, "").toLowerCase();
  const t = c.fidelity.replace(/\s/g, "").toLowerCase();
  if (!q) return false;
  if (q === t) return true;
  const mia = /^mc-?0*(\d+)$/.exec(t);
  const cercata = /^(?:mc)?-?0*(\d+)$/.exec(q);
  return Boolean(mia && cercata && mia[1] === cercata[1]);
}

/**
 * Clienti che corrispondono alla ricerca, dal più al meno pertinente:
 * tessera esatta, poi nome/telefono/tessera che contengono quanto scritto e
 * solo se non c'è niente di meglio i nomi simili (refusi di battitura).
 */
export function cercaClienti(
  clients: FidelityClient[],
  query: string
): { trovati: FidelityClient[]; simili: boolean } {
  const q = semplifica(query);
  if (!q) return { trovati: clients, simili: false };

  const parole = q.split(" ");
  const cifre = /^[\d\s+./-]+$/.test(query.trim()) ? soloCifre(query) : "";
  const punteggio = (c: FidelityClient): number => {
    if (tesseraEsatta(c, query)) return 0;
    const nome = semplifica(c.nome);
    const paroleNome = nome.split(" ");
    if (parole.every((p) => paroleNome.some((n) => n.startsWith(p)))) return 1;
    // Anche senza spazi: "dangelo" e "deluca" sono come li si digita di fretta.
    if (parole.every((p) => nome.includes(p)) || nome.replace(/ /g, "").includes(q.replace(/ /g, ""))) return 2;
    if (cifre.length >= 3 && [c.cellulare, c.telefono].some((t) => soloCifre(t).includes(cifre))) return 3;
    const tessera = semplifica(c.fidelity ?? "").replace(/ /g, "");
    const cercata = senzaZeri(q.replace(/ /g, ""));
    if (cercata.length >= 2 && tessera.includes(cercata)) return 4;
    return -1;
  };

  const esatti = clients
    .map((c) => ({ c, p: punteggio(c) }))
    .filter((r) => r.p >= 0)
    .sort((a, b) => a.p - b.p || a.c.nome.localeCompare(b.c.nome, "it"));
  if (esatti.length > 0) return { trovati: esatti.map((r) => r.c), simili: false };

  const simili = clients
    .filter((c) => matchesQuery(semplifica(c.nome), q))
    .sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  return { trovati: simili, simili: simili.length > 0 };
}
