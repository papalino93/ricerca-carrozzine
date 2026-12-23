import { listCommesse } from "@/lib/commesse";
import { listClients } from "@/lib/clients";
import { getSettingsSafe } from "@/lib/settings";
import { listOperatori } from "@/lib/operatori";
import { CommesseClient } from "@/components/CommesseClient";

export const dynamic = "force-dynamic";

export default async function CommessePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const [params, commesse, settings, clients, operatori] = await Promise.all([
    searchParams,
    // Senza catch: se Google non risponde si vede la pagina di errore con
    // "Riprova" (error.tsx), non un elenco vuoto che sembra vero.
    listCommesse(),
    // Safe: qui le impostazioni servono solo per "puntiPerEuro" (contorno),
    // non deve far crashare l'intera pagina se il foglio non risponde.
    getSettingsSafe(),
    listClients().catch(() => []),
    listOperatori().catch(() => []),
  ]);
  const q = Array.isArray(params.q) ? params.q[0] : params.q;
  const clienti = clients.map((c) => ({ nome: c.nome, telefono: c.telefono || c.cellulare || null }));
  return (
    <CommesseClient
      // Un nuovo link a una scheda riparte da quella, anche restando sulla pagina.
      key={q ?? ""}
      initialCommesse={commesse}
      initialQuery={q}
      puntiPerEuro={settings.puntiPerEuro}
      clienti={clienti}
      operatori={operatori}
    />
  );
}
