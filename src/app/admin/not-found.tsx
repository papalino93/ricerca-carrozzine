import { SchermataNonTrovata } from "@/components/SchermataNonTrovata";

/** Come app/not-found.tsx, ma con il menu dell'amministrazione ancora al
 *  suo posto (es. una fascicolazione eliminata). */
export default function NonTrovataAmministrazione() {
  return (
    <SchermataNonTrovata
      collegamenti={[
        { href: "/admin/fascicoli/archivio", label: "Archivio fascicolazioni" },
        { href: "/admin", label: "Magazzino" },
      ]}
    />
  );
}
