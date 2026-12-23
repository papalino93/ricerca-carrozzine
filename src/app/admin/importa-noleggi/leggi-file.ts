// Lettura di un file .xlsx o .csv direttamente nel browser: il file non viene
// caricato da nessuna parte, al server arrivano solo le colonne scelte.
//
// Perché non una libreria: un .xlsx è uno zip con dentro degli XML, e il
// browser sa già decomprimerlo (DecompressionStream). Leggerlo qui permette di
// conservare ciò che le librerie generiche buttano via e che per noi conta:
// gli zeri iniziali dati dal formato della cella (00123), le date distinte
// dai numeri, le celle in errore, le righe nascoste da un filtro.

import { dataDaSeriale, type Cella } from "@/lib/noleggi-import";

export interface Foglio {
  nome: string;
  /** righe[i] è la riga i+1 di Excel; le celle mancanti sono undefined. */
  righe: Cella[][];
  righeNascoste: number;
}

export const MAX_BYTE_FILE = 10_000_000;
/** Oltre questa dimensione decompressa non è un elenco di noleggi. */
const MAX_BYTE_ESTRATTI = 120_000_000;
const MAX_RIGHE_FOGLIO = 20_000;
const MAX_COLONNE = 120;

/** Errore con un messaggio già pronto per chi usa la pagina. */
export class FileNonLeggibile extends Error {}

const SALVA_COME = "Aprilo con Excel, scegli File → Salva con nome → “Cartella di lavoro di Excel (.xlsx)” e carica il file nuovo.";

export async function leggiFile(nome: string, dati: ArrayBuffer): Promise<Foglio[]> {
  const b = new Uint8Array(dati);
  if (b.length === 0) throw new FileNonLeggibile("Il file è vuoto.");
  if (b.length > MAX_BYTE_FILE) throw new FileNonLeggibile("Il file è troppo grande (massimo 10 MB): forse contiene immagini. Copia solo la tabella in un file nuovo.");
  if (b[0] === 0x50 && b[1] === 0x4b) return leggiXlsx(b);
  // Vecchio formato .xls, oppure .xlsx protetto da password: stesso contenitore.
  if (b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0)
    throw new FileNonLeggibile(`Questo è un vecchio file .xls, oppure è protetto da password. ${SALVA_COME} Se chiede una password, toglila prima.`);
  const testo = decodifica(b);
  if (/^\s*(?:<!doctype|<html|<\?xml|<table)/i.test(testo) || testo.startsWith("%PDF") || testo.includes("\u0000"))
    throw new FileNonLeggibile(`Non riesco a leggere questo file: serve un Excel (.xlsx) o un CSV. ${/\.xls$/i.test(nome) ? SALVA_COME : ""}`.trim());
  const righe = leggiCsv(testo);
  if (righe.length === 0) throw new FileNonLeggibile("Il file è vuoto.");
  return [{ nome: "CSV", righe, righeNascoste: 0 }];
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

function decodifica(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    // I CSV salvati da Excel su Windows spesso non sono UTF-8: letti come
    // tali, le lettere accentate dei cognomi andrebbero perse.
    return new TextDecoder("windows-1252").decode(b);
  }
}

function dividiCsv(testo: string, sep: string, virgolette: boolean, maxRighe = Infinity): { righe: string[][]; aperta: boolean } {
  const righe: string[][] = [];
  let riga: string[] = [];
  let campo = "";
  let dentro = false;
  for (let i = 0; i < testo.length && righe.length < maxRighe; i++) {
    const ch = testo[i];
    if (dentro) {
      if (ch !== '"') campo += ch;
      else if (testo[i + 1] === '"') {
        campo += '"';
        i++;
      } else dentro = false;
    } else if (virgolette && ch === '"' && campo.trim() === "") {
      campo = "";
      dentro = true;
    } else if (ch === sep) {
      riga.push(campo);
      campo = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && testo[i + 1] === "\n") i++;
      riga.push(campo);
      righe.push(riga);
      riga = [];
      campo = "";
    } else campo += ch;
  }
  if (campo !== "" || riga.length > 0) {
    riga.push(campo);
    righe.push(riga);
  }
  return { righe, aperta: dentro };
}

function leggiCsv(testo: string): Cella[][] {
  let src = testo.replace(/^\ufeff/, "");
  let sep: string | null = null;
  const dichiarato = /^sep=(.)\r?\n/i.exec(src);
  if (dichiarato) {
    sep = dichiarato[1];
    src = src.slice(dichiarato[0].length);
  }
  if (!sep) {
    // Il separatore giusto è quello che divide più righe nello stesso numero di colonne.
    let migliore = 0;
    sep = ";";
    for (const s of [";", "\t", ",", "|"]) {
      const conteggi = new Map<number, number>();
      const { righe } = dividiCsv(src, s, true, 60);
      const piene = righe.filter((r) => r.some((c) => c.trim() !== ""));
      for (const r of piene) conteggi.set(r.length, (conteggi.get(r.length) ?? 0) + 1);
      for (const [colonne, n] of conteggi) {
        const punti = colonne > 1 ? (n / piene.length) * Math.min(colonne, 12) : 0;
        if (punti > migliore) {
          migliore = punti;
          sep = s;
        }
      }
    }
  }
  let esito = dividiCsv(src, sep, true);
  // Una virgoletta mai chiusa ingoierebbe in silenzio il resto del file.
  if (esito.aperta) esito = dividiCsv(src, sep, false);
  if (esito.righe.length > MAX_RIGHE_FOGLIO) throw new FileNonLeggibile(`Il file ha troppe righe (massimo ${MAX_RIGHE_FOGLIO}).`);
  const righe = esito.righe.map((r) =>
    // ="0012" è il trucco con cui alcuni programmi proteggono gli zeri iniziali.
    r.slice(0, MAX_COLONNE).map((v): Cella => ({ v: v.replace(/^="([^"]*)"$/, "$1").trim() }))
  );
  while (righe.length > 0 && righe[righe.length - 1].every((c) => c.v === "")) righe.pop();
  return righe;
}

/* ------------------------------------------------------------------ */
/* ZIP                                                                 */
/* ------------------------------------------------------------------ */

const DANNEGGIATO = "Il file sembra danneggiato o incompleto: prova a riaprirlo con Excel e a salvarlo di nuovo.";

function apriZip(b: Uint8Array) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let fine = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_600); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      fine = i;
      break;
    }
  }
  if (fine < 0) throw new FileNonLeggibile(DANNEGGIATO);
  const voci = new Map<string, { metodo: number; compressi: number; inizio: number; cifrato: boolean }>();
  let p = dv.getUint32(fine + 16, true);
  const n = dv.getUint16(fine + 10, true);
  for (let i = 0; i < n; i++) {
    if (p + 46 > b.length || dv.getUint32(p, true) !== 0x02014b50) throw new FileNonLeggibile(DANNEGGIATO);
    const lNome = dv.getUint16(p + 28, true);
    const nome = new TextDecoder().decode(b.subarray(p + 46, p + 46 + lNome)).replace(/\\/g, "/");
    voci.set(nome.toLowerCase(), {
      cifrato: (dv.getUint16(p + 8, true) & 1) === 1,
      metodo: dv.getUint16(p + 10, true),
      compressi: dv.getUint32(p + 20, true),
      inizio: dv.getUint32(p + 42, true),
    });
    p += 46 + lNome + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }

  let totale = 0;
  async function estrai(nome: string): Promise<string | null> {
    const v = voci.get(nome.toLowerCase());
    if (!v) return null;
    if (v.cifrato) throw new FileNonLeggibile("Il file è protetto da password: toglila e ricaricalo.");
    if (v.inizio + 30 > b.length) throw new FileNonLeggibile(DANNEGGIATO);
    const dati = v.inizio + 30 + dv.getUint16(v.inizio + 26, true) + dv.getUint16(v.inizio + 28, true);
    const grezzi = b.slice(dati, dati + v.compressi);
    if (v.metodo === 0) return new TextDecoder().decode(grezzi);
    if (v.metodo !== 8) throw new FileNonLeggibile(DANNEGGIATO);
    if (typeof DecompressionStream === "undefined")
      throw new FileNonLeggibile("Questo browser è troppo vecchio per leggere i file Excel: aggiornalo, oppure salva il file come CSV.");
    // Si conta mentre si estrae: la dimensione dichiarata nello zip può mentire.
    const lettore = new Blob([grezzi]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const dec = new TextDecoder();
    let out = "";
    try {
      for (;;) {
        const { done, value } = await lettore.read();
        if (done) break;
        totale += value.length;
        if (totale > MAX_BYTE_ESTRATTI) throw new FileNonLeggibile("Il file contiene troppi dati per essere un elenco di noleggi.");
        out += dec.decode(value, { stream: true });
      }
    } catch (err) {
      if (err instanceof FileNonLeggibile) throw err;
      throw new FileNonLeggibile(DANNEGGIATO);
    }
    return out + dec.decode();
  }
  return { ha: (nome: string) => voci.has(nome.toLowerCase()), nomi: [...voci.keys()], estrai };
}

/* ------------------------------------------------------------------ */
/* XML                                                                 */
/* ------------------------------------------------------------------ */

const ENTITA: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodificaXml(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (tutto, e: string) => {
    if (e[0] !== "#") return ENTITA[e] ?? tutto;
    const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
  });
}

type Attributi = Record<string, string>;
interface Gestore {
  apri?(nome: string, attr: Attributi): void;
  chiudi?(nome: string): void;
  testo?(t: string): void;
}

/** Scorre un XML un elemento alla volta. I prefissi (x:row, r:id) si ignorano: cambiano da programma a programma. */
function scorriXml(xml: string, g: Gestore): void {
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) break;
    if (lt > i) g.testo?.(decodificaXml(xml.slice(i, lt)));
    if (xml.startsWith("<!--", lt)) {
      const f = xml.indexOf("-->", lt);
      i = f < 0 ? xml.length : f + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", lt)) {
      const f = xml.indexOf("]]>", lt);
      g.testo?.(xml.slice(lt + 9, f < 0 ? undefined : f));
      i = f < 0 ? xml.length : f + 3;
      continue;
    }
    // Un ">" può stare dentro un attributo: si cerca quello fuori dalle virgolette.
    let gt = lt + 1;
    let q = "";
    for (; gt < xml.length; gt++) {
      const ch = xml[gt];
      if (q) {
        if (ch === q) q = "";
      } else if (ch === '"' || ch === "'") q = ch;
      else if (ch === ">") break;
    }
    const tag = xml.slice(lt + 1, gt);
    i = gt + 1;
    if (tag[0] === "?" || tag[0] === "!") continue;
    const locale = (s: string) => s.slice(s.indexOf(":") + 1);
    if (tag[0] === "/") {
      g.chiudi?.(locale(tag.slice(1).trim()));
      continue;
    }
    const nome = locale(/^[^\s/]+/.exec(tag)?.[0] ?? "");
    const attr: Attributi = {};
    for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attr[locale(m[1])] = decodificaXml(m[2] ?? m[3] ?? "");
    g.apri?.(nome, attr);
    if (tag.endsWith("/")) g.chiudi?.(nome);
  }
}

/* ------------------------------------------------------------------ */
/* XLSX                                                                */
/* ------------------------------------------------------------------ */

/** Come mostrare il numero di una cella, dedotto dal suo formato. */
type Formato = { tipo: "generico" } | { tipo: "data" } | { tipo: "ora" } | { tipo: "zeri"; cifre: number; prima: string; dopo: string };

function interpretaFormato(id: number, codice: string | undefined): Formato {
  if (codice === undefined) {
    if ((id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)) return { tipo: "data" };
    if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return { tipo: "ora" };
    return { tipo: "generico" };
  }
  const sezione = codice.split(";")[0];
  // Formati come 00000 o "N"000: ciò che si legge in Excel (N012) non è il numero salvato (12).
  const zeri = /^((?:"[^"]*"|\\.|[NA-CF-GI-LO-RT-X_-])*)(0+)((?:"[^"]*"|\\.)*)$/.exec(sezione);
  if (zeri) {
    const nudo = (s: string) => s.replace(/"([^"]*)"|\\(.)/g, (_, a, b) => a ?? b);
    const prima = nudo(zeri[1]);
    if (zeri[2].length > 1 || /[\p{L}\p{N}]/u.test(prima)) return { tipo: "zeri", cifre: zeri[2].length, prima, dopo: nudo(zeri[3]) };
    return { tipo: "generico" };
  }
  const nudo = sezione.replace(/"[^"]*"|\\.|_.|\*.|\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, "");
  if (/general/i.test(nudo)) return { tipo: "generico" };
  if (/[dy]/i.test(nudo) || /mmm/i.test(nudo)) return { tipo: "data" };
  if (/[hs]/i.test(nudo)) return { tipo: "ora" };
  return { tipo: "generico" };
}

function indiceColonna(rif: string): number {
  let n = 0;
  for (let i = 0; i < rif.length; i++) {
    const c = rif.charCodeAt(i);
    if (c < 65 || c > 90) break;
    n = n * 26 + c - 64;
  }
  return n - 1;
}

function leggiTestiCondivisi(xml: string | null): string[] {
  const out: string[] = [];
  if (!xml) return out;
  let si = "";
  let inT = false;
  let fonetica = false;
  scorriXml(xml, {
    apri(n) {
      if (n === "si") si = "";
      else if (n === "rPh") fonetica = true;
      else if (n === "t") inT = true;
    },
    testo(t) {
      if (inT && !fonetica) si += t;
    },
    chiudi(n) {
      if (n === "t") inT = false;
      else if (n === "rPh") fonetica = false;
      else if (n === "si") out.push(si);
    },
  });
  return out;
}

function leggiStili(xml: string | null): Formato[] {
  const personali = new Map<number, string>();
  const out: Formato[] = [];
  if (!xml) return out;
  let dentro = false;
  scorriXml(xml, {
    apri(n, a) {
      if (n === "numFmt" && a.numFmtId) personali.set(Number(a.numFmtId), a.formatCode ?? "");
      else if (n === "cellXfs") dentro = true;
      else if (n === "xf" && dentro) {
        const id = Number(a.numFmtId ?? 0);
        out.push(interpretaFormato(id, personali.get(id)));
      }
    },
    chiudi(n) {
      if (n === "cellXfs") dentro = false;
    },
  });
  return out;
}

// _x000D_ è come Excel scrive un a capo dentro una cella.
const testoExcel = (s: string) => s.replace(/_x([\dA-F]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).trim();

function leggiFoglio(xml: string, condivisi: string[], stili: Formato[], da1904: boolean): Omit<Foglio, "nome"> {
  const righe: Cella[][] = [];
  const unioni: string[] = [];
  let righeNascoste = 0;
  let r = -1;
  let nascosta = false;
  let col = -1;
  let tipo = "";
  let stile = 0;
  let v = "";
  let inV = false;
  let inT = false;
  let fonetica = false;

  const converti = (): Cella | null => {
    if (tipo === "s" || tipo === "str" || tipo === "inlineStr") {
      const t = testoExcel(tipo === "s" ? (condivisi[Number(v)] ?? "") : v);
      return t ? { v: t } : null;
    }
    if (v.trim() === "") return null;
    if (tipo === "e") return { v: v.trim(), t: "e" };
    if (tipo === "b") return { v: v.trim() === "1" ? "Sì" : "No" };
    if (tipo === "d") return { v: v.trim().slice(0, 10), t: "d" };
    const n = Number(v);
    if (!Number.isFinite(n)) return { v: v.trim() };
    const f = stili[stile] ?? { tipo: "generico" };
    if (f.tipo === "data" && n >= 1 && n < 2_958_466) return { v: dataDaSeriale(da1904 ? n + 1462 : n), t: "d" };
    if (f.tipo === "ora") {
      const minuti = Math.round((n % 1) * 1440);
      return { v: `${String(Math.floor(minuti / 60)).padStart(2, "0")}:${String(minuti % 60).padStart(2, "0")}` };
    }
    if (f.tipo === "zeri" && Number.isInteger(n) && n >= 0) return { v: `${f.prima}${String(n).padStart(f.cifre, "0")}${f.dopo}` };
    // 15 cifre come Excel: altrimenti 12,3 può diventare 12,300000000000001.
    return { v: String(Number(n.toPrecision(15))), t: "n" };
  };

  scorriXml(xml, {
    apri(n, a) {
      if (n === "row") {
        r = a.r ? Number(a.r) - 1 : r + 1;
        col = -1;
        nascosta = a.hidden === "1" || a.hidden === "true";
      } else if (n === "c") {
        col = a.r ? indiceColonna(a.r) : col + 1;
        tipo = a.t ?? "";
        stile = Number(a.s ?? 0);
        v = "";
      } else if (n === "v") inV = true;
      else if (n === "t") inT = true;
      else if (n === "rPh") fonetica = true;
      else if (n === "mergeCell" && a.ref) unioni.push(a.ref);
    },
    testo(t) {
      if (inV || (inT && !fonetica && tipo === "inlineStr")) v += t;
    },
    chiudi(n) {
      if (n === "v") inV = false;
      else if (n === "t") inT = false;
      else if (n === "rPh") fonetica = false;
      else if (n === "c" && col >= 0 && col < MAX_COLONNE) {
        const cella = converti();
        if (!cella) return;
        if (r >= MAX_RIGHE_FOGLIO) throw new FileNonLeggibile(`Il foglio ha troppe righe (massimo ${MAX_RIGHE_FOGLIO}).`);
        while (righe.length <= r) righe.push([]);
        if (nascosta && righe[r].length === 0) righeNascoste++;
        righe[r][col] = cella;
      }
    },
  });

  // Celle unite in verticale (un cliente con tre ausili): il valore vale per tutte le righe unite.
  for (const rif of unioni) {
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(rif);
    if (!m) continue;
    const c = indiceColonna(m[1]);
    const alto = Number(m[2]) - 1;
    const valore = righe[alto]?.[c];
    if (!valore) continue;
    for (let i = alto + 1; i < Math.min(Number(m[4]), righe.length); i++) righe[i][c] ??= valore;
  }
  return { righe, righeNascoste };
}

async function leggiXlsx(b: Uint8Array): Promise<Foglio[]> {
  const zip = apriZip(b);
  if (zip.ha("xl/workbook.bin")) throw new FileNonLeggibile(`Questo è un Excel “binario” (.xlsb). ${SALVA_COME}`);
  if (zip.nomi.some((n) => n.endsWith(".iwa")) || zip.ha("content.xml"))
    throw new FileNonLeggibile("Questo file è di Numbers o LibreOffice: esportalo come Excel (.xlsx) o CSV e carica quello.");

  // Quasi sempre xl/workbook.xml, ma alcuni programmi la mettono altrove: si segue l'indice.
  let principale = "xl/workbook.xml";
  const indice = await zip.estrai("_rels/.rels");
  if (indice) {
    scorriXml(indice, {
      apri(n, a) {
        if (n === "Relationship" && a.Type?.endsWith("/officeDocument") && a.Target) principale = a.Target.replace(/^\//, "");
      },
    });
  }
  const libro = await zip.estrai(principale);
  if (!libro) throw new FileNonLeggibile("Questo non è un file Excel: serve un .xlsx o un CSV.");
  const cartella = principale.slice(0, principale.lastIndexOf("/") + 1);
  const percorso = (t: string) => {
    const parti: string[] = [];
    for (const p of (t.startsWith("/") ? t.slice(1) : cartella + t).split("/")) {
      if (p === "..") parti.pop();
      else if (p !== "." && p !== "") parti.push(p);
    }
    return parti.join("/");
  };

  const fogli: { nome: string; id: string }[] = [];
  let da1904 = false;
  scorriXml(libro, {
    apri(n, a) {
      if (n === "workbookPr") da1904 = a.date1904 === "1" || a.date1904 === "true";
      // I fogli nascosti non li ha in mente chi manda il file: non si propongono.
      else if (n === "sheet" && a.id && (a.state ?? "visible") === "visible") fogli.push({ nome: a.name ?? "Foglio", id: a.id });
    },
  });
  const rel = new Map<string, { tipo: string; dove: string }>();
  const relXml = await zip.estrai(`${cartella}_rels/${principale.slice(cartella.length)}.rels`);
  if (relXml) {
    scorriXml(relXml, {
      apri(n, a) {
        if (n === "Relationship" && a.Id && a.Target) rel.set(a.Id, { tipo: a.Type?.split("/").pop() ?? "", dove: percorso(a.Target) });
      },
    });
  }
  const perTipo = (tipo: string) => [...rel.values()].find((x) => x.tipo === tipo)?.dove;
  const condivisi = leggiTestiCondivisi(await zip.estrai(perTipo("sharedStrings") ?? `${cartella}sharedStrings.xml`));
  const stili = leggiStili(await zip.estrai(perTipo("styles") ?? `${cartella}styles.xml`));

  const out: Foglio[] = [];
  for (const f of fogli) {
    const x = rel.get(f.id);
    if (!x || x.tipo !== "worksheet") continue; // un foglio-grafico non ha celle
    const xml = await zip.estrai(x.dove);
    if (xml) out.push({ nome: f.nome, ...leggiFoglio(xml, condivisi, stili, da1904) });
  }
  const pieni = out.filter((f) => f.righe.length > 0);
  if (pieni.length === 0) throw new FileNonLeggibile("Il file Excel non contiene dati.");
  return pieni;
}
