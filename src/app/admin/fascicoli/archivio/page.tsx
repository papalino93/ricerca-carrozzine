import "@/app/styles/fascicoli.css";
import { listFascicoli } from "@/lib/fascicoli";
import { toFascicoloRiga } from "@/lib/fascicoli-elenco";
import { FascicoliArchivioClient } from "@/components/FascicoliArchivioClient";

export const dynamic = "force-dynamic";

export default async function FascicoliArchivioPage() {
  const fascicoli = await listFascicoli().catch(() => null);
  return <FascicoliArchivioClient fascicoli={(fascicoli ?? []).map(toFascicoloRiga)} errore={fascicoli === null} />;
}
