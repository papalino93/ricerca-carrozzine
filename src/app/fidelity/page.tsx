import { FrontBar } from "@/components/FrontBar";
import { FidelityView } from "@/components/FidelityView";
import { loadFidelity } from "./data";

export const dynamic = "force-dynamic";

export default async function FrontFidelityPage() {
  const data = await loadFidelity();

  return (
    <>
      <FrontBar />
      <FidelityView {...data} commesseHref="/commesse" clientiHref="/clienti" />
    </>
  );
}
