import { FidelityView } from "@/components/FidelityView";
import { loadFidelity } from "@/app/fidelity/data";

export const dynamic = "force-dynamic";

export default async function FidelityPage() {
  const data = await loadFidelity();

  return <FidelityView {...data} commesseHref="/admin/commesse" clientiHref="/admin/clienti" />;
}
