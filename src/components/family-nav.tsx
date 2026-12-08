"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function FamilyNav({ familyId }: { familyId: string }) {
  const path = usePathname();
  const base = `/f/${familyId}`;
  const items = [
    [base, "Painel"],
    [`${base}/dividas`, "Dívidas"],
    [`${base}/relatorios`, "Relatórios"],
    [`${base}/membros`, "Membros"],
    [`${base}/historico`, "Histórico"],
  ] as const;
  return (
    <nav className="nav" aria-label="Seções da família">
      {items.map(([href, label]) => {
        const active = href === base ? path === base : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
