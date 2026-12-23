"use client";

import { SchermataErrore } from "@/components/SchermataErrore";

/** Come app/error.tsx, ma dentro il layout dell'amministrazione: il menu
 *  laterale resta al suo posto e si può passare a un'altra sezione. */
export default function ErroreAmministrazione({ error, retry }: { error: unknown; retry: () => void }) {
  return <SchermataErrore error={error} retry={retry} uscita={{ href: "/", label: "Operatore banco" }} />;
}
