import type { Metadata } from "next";
import { ImportaNoleggiClient } from "@/components/ImportaNoleggiClient";
import "@/app/styles/importa-noleggi.css";

export const metadata: Metadata = { title: "Importa noleggi da file" };

// Nessun dato letto qui: il confronto con il gestionale lo fa l'API quando
// il file è stato scelto, sui dati di quel momento.
export default function ImportaNoleggiPage() {
  return <ImportaNoleggiClient />;
}
