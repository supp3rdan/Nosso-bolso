import Link from "next/link";
import { Empty } from "@/components/ui";
import { describeAudit, formatDateTimeBR, type AuditRow } from "@/lib/audit";
import { requireFamily } from "@/lib/auth";
import { loadMembers } from "@/lib/data/family";

export const metadata = { title: "Histórico" };
const PAGE = 50;

export default async function Page({ params, searchParams }: { params: Promise<{ familyId: string }>; searchParams: Promise<{ p?: string }> }) {
  const { familyId } = await params;
  const page = Math.max(0, Number((await searchParams).p) || 0);
  const { supabase, family, profile } = await requireFamily(familyId);
  const [members, { data }] = await Promise.all([
    loadMembers(supabase, family.id),
    supabase
      .from("audit_log")
      .select("id, actor_id, entity, entity_id, action, old_data, new_data, created_at")
      .eq("family_id", family.id)
      .neq("entity", "installments")
      .order("id", { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE),
  ]);
  const rows = (data ?? []) as AuditRow[];
  const { data: profiles } = await supabase.from("profiles").select("id, full_name");
  const name = (id: string) => members.find((m) => m.userId === id)?.name ?? profiles?.find((p) => p.id === id)?.full_name ?? "Pessoa removida";
  const debtLink = (r: AuditRow) => {
    const id = r.entity === "debts" ? r.entity_id : (r.new_data?.debt_id as string | undefined);
    return id ? `/f/${family.id}/dividas/${id}` : null;
  };

  return (
    <div className="stack">
      <div>
        <h1>Histórico</h1>
        <p className="muted">Tudo o que mudou nesta família, em ordem. Os registros não podem ser editados nem apagados.</p>
      </div>
      {rows.length === 0 ? (
        <Empty title="Nada registrado ainda" />
      ) : (
        <ul className="list panel">
          {rows.slice(0, PAGE).map((r) => {
            const link = debtLink(r);
            return (
              <li key={r.id} style={{ display: "block" }}>
                <span className="muted small">{formatDateTimeBR(r.created_at, profile.timezone)}</span>
                <div>
                  <strong>{r.actor_id ? name(r.actor_id) : "Sistema"}</strong> {describeAudit(r, name)}
                  {link && <> · <Link href={link}>ver dívida</Link></>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="actions">
        {page > 0 && <Link className="btn secondary" href={`?p=${page - 1}`}>Mais recentes</Link>}
        {rows.length > PAGE && <Link className="btn secondary" href={`?p=${page + 1}`}>Mais antigos</Link>}
      </div>
    </div>
  );
}
