"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconClienti, IconCommessa, IconFidelity, IconNoleggio } from "./ReceptionIcons";

const NAV_ITEMS = [
  { href: "/noleggi", label: "Noleggi", icon: <IconNoleggio /> },
  { href: "/commesse", label: "Commesse", icon: <IconCommessa /> },
  { href: "/clienti", label: "Clienti", icon: <IconClienti /> },
  { href: "/fidelity", label: "Fidelity", icon: <IconFidelity /> },
];

/** Le quattro sezioni del banco, sempre a portata di mano nella FrontBar:
 * prima, per passare da Noleggi a Commesse, bisognava ogni volta tornare
 * alla home. La sezione aperta resta evidenziata, anche dentro una scheda
 * (es. /clienti/Rossi accende Clienti). */
export function FrontNav() {
  const pathname = usePathname();

  return (
    <nav className="front-nav" aria-label="Sezioni del banco">
      {NAV_ITEMS.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`front-nav-link ${active ? "active" : ""}`}
            aria-current={active ? (pathname === item.href ? "page" : "true") : undefined}
          >
            <span className="front-nav-icon" aria-hidden="true">
              {item.icon}
            </span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
