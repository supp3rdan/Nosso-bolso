import Link from "next/link";
import { DebtFilters } from "@/components/filters";
import { DebtBadge, Empty, Money } from "@/components/ui";
import { requireFamily } from "@/lib/auth";
import { filterDebts, loadFamilyData } from "@/lib/data/family";
import { categoryLabel } from "@/lib/domain/categories";
import { formatDateBR } from "@/lib/domain/dates";
import type { DebtStatus } from "@/lib/domain/status";

export const metadata = { title: "Dívidas" };

export default async function Page({ params, searchParams }: { params: Promise<{ familyId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { familyId } = await params;
  const sp = await searchParams;
  const { supabase, family, profile } = await requireFamily(familyId);
  const { debts, members } = await loadFamilyData(supabase, family.id, profile.timezone);
  const list = filterDebts(debts, { status: sp.status as DebtStatus, category: sp.category, member: sp.member, from: sp.from, to: sp.to });
  const base = `/f/${family.id}`;
  const filtered = Boolean(sp.status || sp.category || sp.member || sp.from || sp.to);

  return (
    <>
      <div className="page-head">
        <h1>Dívidas</h1>
        <Link className="btn" href={`${base}/dividas/nova`}>Registrar dívida</Link>
      </div>
      {debts.length > 0 && <DebtFilters action={`${base}/dividas`} members={members} values={sp} />}
      {list.length === 0 ? (
        filtered ? (
          <Empty title="Nada encontrado com esses filtros" action={<Link href={`${base}/dividas`}>Limpar filtros</Link>} />
        ) : (
          <Empty title="Nenhuma dívida registrada" action={<Link className="btn" href={`${base}/dividas/nova`}>Registrar a primeira</Link>}>
            Registre uma dívida para dividir entre as pessoas e acompanhar as parcelas.
          </Empty>
        )
      ) : (
        <div className="table-wrap panel" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr>
                <th>Dívida</th>
                <th>Situação</th>
                <th>Próximo vencimento</th>
                <th className="r">Pago</th>
                <th className="r">Falta</th>
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.debt.id}>
                  <td>
                    <Link href={`${base}/dividas/${d.debt.id}`} className="title" style={{ fontWeight: 600 }}>{d.debt.description}</Link>
                    <div className="small muted">{categoryLabel(d.debt.category)} · {d.debt.installment_count}× · total <Money cents={d.state.totalCents} /></div>
                  </td>
                  <td><DebtBadge status={d.state.status} /></td>
                  <td className="num">{d.state.nextDue ? formatDateBR(d.state.nextDue.dueDate) : "—"}</td>
                  <td className="r"><Money cents={d.state.paidCents} /></td>
                  <td className="r"><Money cents={d.state.status === "canceled" ? 0 : d.state.remainingCents} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>{list.length} {list.length === 1 ? "dívida" : "dívidas"}</td>
                <td className="r"><Money cents={list.reduce((a, d) => a + d.state.paidCents, 0)} /></td>
                <td className="r"><Money cents={list.filter((d) => d.state.status !== "canceled").reduce((a, d) => a + d.state.remainingCents, 0)} /></td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}
