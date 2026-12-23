import "server-only";
import { listCategories } from "./categories";
import { listDevices } from "./devices";
import { listSottocategorie } from "./sottocategorie";
import { listTariffe, type Tariffa } from "./tariffe";

export interface VoceSottocategoria {
  categoria: string;
  nome: string;
  /** Ausili (archiviati inclusi) che la usano oggi. */
  ausili: number;
  /** false se è scritta su qualche ausilio ma non è nell'elenco gestito da
   * Impostazioni: nella scheda dell'ausilio il campo è a testo libero. */
  inElenco: boolean;
}

/** Categorie, sottocategorie e tariffe insieme: le schede Categorie e
 * Tariffe mostrano gli stessi dati da due lati, e tenerne due copie nella
 * pagina voleva dire vedere in una scheda ciò che nell'altra era già stato
 * cambiato. */
export interface Catalogo {
  categorie: string[];
  /** Ausili per categoria; la chiave è il nome in minuscolo. */
  ausiliPerCategoria: Record<string, number>;
  sottocategorie: VoceSottocategoria[];
  tariffe: Tariffa[];
}

export async function leggiCatalogo(): Promise<Catalogo> {
  const [categorie, devices, elenco, tariffe] = await Promise.all([
    listCategories(),
    listDevices(),
    listSottocategorie(),
    listTariffe(),
  ]);

  const chiave = (categoria: string, nome: string) => `${categoria.trim().toLowerCase()}\n${nome.trim().toLowerCase()}`;
  const voci = new Map<string, VoceSottocategoria>();
  for (const r of elenco) {
    voci.set(chiave(r.categoria, r.nome), { categoria: r.categoria, nome: r.nome, ausili: 0, inElenco: true });
  }

  const ausiliPerCategoria: Record<string, number> = {};
  for (const d of devices) {
    const cat = d.categoria.trim().toLowerCase();
    ausiliPerCategoria[cat] = (ausiliPerCategoria[cat] ?? 0) + 1;
    const nome = d.sottocategoria?.trim();
    if (!nome) continue;
    const k = chiave(d.categoria, nome);
    const voce = voci.get(k) ?? { categoria: d.categoria, nome, ausili: 0, inElenco: false };
    voce.ausili++;
    voci.set(k, voce);
  }

  return { categorie, ausiliPerCategoria, sottocategorie: [...voci.values()], tariffe };
}

/** Il catalogo aggiornato da allegare alla risposta di una modifica. Se la
 * rilettura fallisce la modifica è comunque riuscita: null, non un errore
 * che farebbe credere il contrario (e ripetere l'operazione). */
export async function catalogoAggiornato(): Promise<Catalogo | null> {
  return leggiCatalogo().catch(() => null);
}
