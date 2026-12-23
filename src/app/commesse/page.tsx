import { listCommesse } from "@/lib/commesse";
import { listClients } from "@/lib/clients";
import { listOperatori } from "@/lib/operatori";
import { FrontBar } from "@/components/FrontBar";
import { CommesseBanco } from "@/components/CommesseBanco";

export const dynamic = "force-dynamic";

export default async function FrontCommessePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; cliente?: string | string[] }>;
}) {
  const [params, commesse, clients, operatori] = await Promise.all([
    searchParams,
    // Senza catch: se Google non risponde si vede la pagina di errore con
    // "Riprova" (error.tsx), non un elenco vuoto che sembra vero.
    listCommesse(),
    listClients().catch(() => []),
    listOperatori().catch(() => []),
  ]);
  const q = Array.isArray(params.q) ? params.q[0] : params.q;
  const cliente = Array.isArray(params.cliente) ? params.cliente[0] : params.cliente;
  const clienti = clients.map((c) => ({ nome: c.nome, telefono: c.telefono || c.cellulare || null }));
  return (
    <>
      <FrontBar />
      <CommesseBanco
        // Un nuovo link a una scheda riparte da quella, anche restando sulla pagina.
        key={`${q ?? ""}|${cliente ?? ""}`}
        initialCommesse={commesse}
        initialQuery={q}
        initialCliente={cliente}
        clienti={clienti}
        operatori={operatori}
      />
    </>
  );
}
