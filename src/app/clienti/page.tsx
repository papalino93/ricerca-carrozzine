import { FrontBar } from "@/components/FrontBar";
import { ClientsClient } from "@/components/ClientsClient";
import { caricaElencoClienti } from "@/lib/clients-page";

export const dynamic = "force-dynamic";

export default async function FrontClientiPage() {
  const { clients, noleggi } = await caricaElencoClienti();
  return (
    <>
      <FrontBar />
      <ClientsClient clients={clients} noleggi={noleggi} contesto="banco" />
    </>
  );
}
