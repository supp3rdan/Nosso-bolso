import Link from "next/link";
import { FamilyNav } from "@/components/family-nav";
import { requireFamily } from "@/lib/auth";

export default async function FamilyLayout({ children, params }: { children: React.ReactNode; params: Promise<{ familyId: string }> }) {
  const { familyId } = await params;
  const { family } = await requireFamily(familyId);
  return (
    <>
      <div style={{ background: "var(--surface)", borderBottom: "1px solid var(--line)" }}>
        <div className="topbar-inner" style={{ paddingBottom: 0 }}>
          <span className="muted small"><Link href="/familias">Famílias</Link> /</span>
          <strong>{family.name}</strong>
        </div>
        <FamilyNav familyId={family.id} />
      </div>
      <main id="conteudo">{children}</main>
    </>
  );
}
