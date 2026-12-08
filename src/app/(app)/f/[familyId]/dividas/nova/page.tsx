import Link from "next/link";
import { DebtForm } from "@/components/debt-form";
import { requireFamily } from "@/lib/auth";
import { loadMembers } from "@/lib/data/family";

export const metadata = { title: "Registrar dívida" };

export default async function Page({ params }: { params: Promise<{ familyId: string }> }) {
  const { familyId } = await params;
  const { supabase, family, user, today } = await requireFamily(familyId);
  const members = await loadMembers(supabase, family.id);
  return (
    <div style={{ maxWidth: 760 }}>
      <p className="small"><Link href={`/f/${family.id}/dividas`}>← Dívidas</Link></p>
      <h1>Registrar dívida</h1>
      <p className="muted">Preencha o básico; a divisão e as parcelas aparecem calculadas embaixo antes de salvar.</p>
      <DebtForm
        familyId={family.id}
        members={members.map((m) => ({ userId: m.userId, name: m.name }))}
        currentUserId={user.id}
        today={today}
        insightsEnabled={family.insights_enabled}
      />
    </div>
  );
}
