import { NextResponse, type NextRequest } from "next/server";
import { requireFamily } from "@/lib/auth";
import { centsToPlain, toCsv } from "@/lib/csv";
import { filterDebts, loadFamilyData } from "@/lib/data/family";
import { categoryLabel } from "@/lib/domain/categories";
import { DEBT_STATUS_LABELS, PAYMENT_STATUS_LABELS, type DebtStatus } from "@/lib/domain/status";

export async function GET(request: NextRequest, { params }: { params: Promise<{ familyId: string }> }) {
  const { familyId } = await params;
  const { supabase, family, profile } = await requireFamily(familyId); // 404 para quem não é membro
  const sp = request.nextUrl.searchParams;
  const data = await loadFamilyData(supabase, family.id, profile.timezone);
  const name = (id: string) => data.members.find((m) => m.userId === id)?.name ?? "Pessoa removida";
  const stamp = data.today;
  const slug = family.name.normalize("NFD").replace(/[^\w]+/g, "-").toLowerCase();

  if (sp.get("format") === "json") {
    const { data: audit } = await supabase.from("audit_log").select("*").eq("family_id", family.id).order("id");
    const body = JSON.stringify(
      {
        exportado_em: new Date().toISOString(),
        observacao: "Valores em centavos (inteiros).",
        familia: family,
        membros: data.members,
        dividas: data.debts.map((d) => ({ ...d.debt, situacao: d.state.status, participantes: d.participants, parcelas: d.state.installments, pagamentos: d.payments })),
        auditoria: audit ?? [],
      },
      null,
      2,
    );
    return new NextResponse(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="familia-${slug}-${stamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const debts = filterDebts(data.debts, {
    status: (sp.get("status") ?? "") as DebtStatus,
    category: sp.get("category") ?? undefined,
    member: sp.get("member") ?? undefined,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
  });
  const rows = debts.flatMap((d) => [
    [d.debt.created_at.slice(0, 10), "dívida", d.debt.description, categoryLabel(d.debt.category), name(d.debt.responsible_user_id), centsToPlain(d.state.totalCents), DEBT_STATUS_LABELS[d.state.status], centsToPlain(d.state.paidCents), centsToPlain(d.state.status === "canceled" ? 0 : d.state.remainingCents)],
    ...d.payments.map((p) => [p.paid_at, "pagamento", d.debt.description, categoryLabel(d.debt.category), name(p.payer_id), centsToPlain(p.amount_cents), PAYMENT_STATUS_LABELS[p.status], "", ""]),
  ]);
  const csv = toCsv(["Data", "Tipo", "Descrição", "Categoria", "Pessoa", "Valor (R$)", "Situação", "Pago (R$)", "Falta (R$)"], rows);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="familia-${slug}-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
