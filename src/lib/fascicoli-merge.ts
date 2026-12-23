import type { FascicoloRecord } from "./fascicoli-types";

type Oggetto = Record<string, unknown>;

const isOggetto = (v: unknown): v is Oggetto => typeof v === "object" && v !== null && !Array.isArray(v);

function uguali(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => uguali(v, b[i]));
  if (isOggetto(a) && isOggetto(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => uguali(a[k], b[k]));
  }
  return false;
}

/** Elenco di righe numerate (fasi di lavorazione, visite) come oggetto per
 * numero, così due persone possono toccare righe diverse. */
function perNumero(v: unknown): Oggetto | null {
  if (!Array.isArray(v) || !v.every((x) => isOggetto(x) && typeof x.numero === "number")) return null;
  return Object.fromEntries(v.map((x) => [x.numero, x]));
}

function unisci(base: unknown, mio: unknown, altrui: unknown, percorso: string, conflitti: string[]): unknown {
  if (uguali(mio, base)) return altrui;
  if (uguali(altrui, base) || uguali(mio, altrui)) return mio;

  const [rb, rm, ra] = [perNumero(base), perNumero(mio), perNumero(altrui)];
  if (rb && rm && ra) {
    const righe = unisci(rb, rm, ra, percorso, conflitti) as Oggetto;
    return Object.keys(righe)
      .map(Number)
      .sort((a, b) => a - b)
      .map((n) => righe[n]);
  }
  if (isOggetto(mio) && isOggetto(altrui)) {
    const b = isOggetto(base) ? base : {};
    const out: Oggetto = {};
    for (const k of new Set([...Object.keys(altrui), ...Object.keys(mio)])) {
      const v = unisci(b[k], mio[k], altrui[k], percorso ? `${percorso}.${k}` : k, conflitti);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  conflitti.push(percorso);
  return mio;
}

/** La parte della fascicolazione che si modifica dall'editor. */
function modificabile(f: FascicoloRecord) {
  const { contenuto, commessa, tipoDispositivo, operatore, clienteCF, stato } = f;
  return { contenuto, commessa, tipoDispositivo, operatore, clienteCF, archiviato: stato === "archiviato" };
}

/**
 * Unisce due versioni della stessa fascicolazione partite dalla stessa base:
 * chi compila l'anamnesi da un PC e chi segna le fasi da un tablet non si
 * cancellano a vicenda. `conflitti` elenca i campi cambiati da entrambi in
 * modo diverso; per quelli il risultato tiene il valore di `mio`.
 */
export function unisciFascicolo(
  base: FascicoloRecord,
  mio: FascicoloRecord,
  altrui: FascicoloRecord
): { unito: FascicoloRecord; conflitti: string[] } {
  const conflitti: string[] = [];
  const { archiviato, ...campi } = unisci(
    modificabile(base),
    modificabile(mio),
    modificabile(altrui),
    "",
    conflitti
  ) as ReturnType<typeof modificabile>;
  return {
    unito: { ...altrui, ...campi, stato: archiviato ? "archiviato" : altrui.stato === "archiviato" ? mio.stato : altrui.stato },
    conflitti,
  };
}
