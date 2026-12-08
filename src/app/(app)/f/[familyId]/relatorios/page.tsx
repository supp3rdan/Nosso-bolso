import { MonthlyBars } from "@/components/bar-chart";
import { DebtFilters } from "@/components/filters";
import { Empty, EstimatedBadge, Money } from "@/components/ui";
import { requireFamily } from "@/lib/auth";
import { filterDebts, loadFamilyData, monthlyHistory, summarize } from "@/lib/data/family";
import { categoryLabel } from "@/lib/domain/categories";
import { formatMonthBR, monthKey } from "@/lib/domain/dates";
import type { DebtStatus } from "@/lib/domain/status";
import { forecastNextMonth, nextMonthKey } from "@/lib/insights/forecast";
import { INSIGHTS_DISCLAIMER, safeInsight } from "@/lib/insights/suggestions";

export const metadata = { title: "Relatórios" };

export default async function Page({ params, searchParams }: { params: Promise<{ familyId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { familyId } = await params;
  const sp = await searchParams;
  const { supabase, family, profile } = await requireFamily(familyId);
  const data = await loadFamilyData(supabase, family.id, profile.timezone);
  const debts = filterDebts(data.debts, { status: sp.status as DebtStatus, category: sp.category, member: sp.member, from: sp.from, to: sp.to });
  const s = summarize(debts, data.members, data.today);
  const history = monthlyHistory(debts, 12, data.today);
  const base = `/f/${family.id}`;
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();

  const byCategory = new Map<string, { total: number; paid: number; remaining: number }>();
  for (const d of debts) {
    if (d.state.status === "canceled") continue;
    const c = byCategory.get(d.debt.category) ?? { total: 0, paid: 0, remaining: 0 };
    c.total += d.state.totalCents;
    c.paid += d.state.paidCents;
    c.remaining += d.state.remainingCents;
    byCategory.set(d.debt.category, c);
  }
  const thisMonth = monthKey(data.today);
  const forecast = family.insights_enabled
    ? safeInsight(
        () =>
          forecastNextMonth({
            currentMonth: thisMonth,
            scheduledNextMonthCents: s.allOpenInstallments.filter((u) => monthKey(u.installment.dueDate) === nextMonthKey(thisMonth)).reduce((a, u) => a + u.remainingCents, 0),
            monthsOfNewDebts: history.map((h) => ({ month: h.month, cents: h.registeredCents })),
          }),
        null,
      )
    : null;

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Relatórios</h1>
        <div className="actions" style={{ marginTop: 0 }}>
          <a className="btn secondary" href={`/api/families/${family.id}/export?format=csv${qs ? `&${qs}` : ""}`}>Exportar planilha (CSV)</a>
          <a className="btn secondary" href={`/api/families/${family.id}/export?format=json`}>Exportar tudo (JSON)</a>
        </div>
      </div>
      <DebtFilters action={`${base}/relatorios`} members={data.members} values={sp} />

      {debts.length === 0 ? (
        <Empty title="Sem dados para este filtro" />
      ) : (
        <>
          <section className="panel" aria-labelledby="totais">
            <h2 id="totais">Totais</h2>
            <dl className="facts" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
              <div><dt>Registrado</dt><dd><Money cents={s.totalCents} /></dd></div>
              <div className="is-paid"><dt>Pago</dt><dd><Money cents={s.paidCents} /></dd></div>
              <div><dt>Pendente (no prazo)</dt><dd><Money cents={s.remainingCents - s.overdueCents} /></dd></div>
              <div className="is-over"><dt>Atrasado</dt><dd><Money cents={s.overdueCents} /></dd></div>
              {forecast?.estimatedNewCents != null && (
                <div className="is-est"><dt>Novas despesas em {formatMonthBR(forecast.month)} <EstimatedBadge /></dt><dd>~<Money cents={forecast.estimatedNewCents} /></dd></div>
              )}
            </dl>
            {forecast?.estimatedNewCents != null && <p className="small muted" style={{ marginTop: 12 }}>{forecast.explanation} {INSIGHTS_DISCLAIMER}</p>}
          </section>

          <section className="panel" aria-labelledby="historico-mensal">
            <h2 id="historico-mensal">Histórico mensal (12 meses)</h2>
            <MonthlyBars title="Despesas registradas e pagamentos por mês" a="Despesas registradas" b="Pagamentos" rows={history.map((h) => ({ month: h.month, a: h.registeredCents, b: h.paidCents }))} />
          </section>

          <div className="grid-2">
            <section className="panel" aria-labelledby="categorias">
              <h2 id="categorias">Por categoria</h2>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Categoria</th><th className="r">Total</th><th className="r">Pago</th><th className="r">Falta</th></tr></thead>
                  <tbody>
                    {[...byCategory.entries()].sort((a, b) => b[1].total - a[1].total).map(([c, v]) => (
                      <tr key={c}><td>{categoryLabel(c)}</td><td className="r"><Money cents={v.total} /></td><td className="r"><Money cents={v.paid} /></td><td className="r"><Money cents={v.remaining} /></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="panel" aria-labelledby="pessoas">
              <h2 id="pessoas">Por pessoa</h2>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Pessoa</th><th className="r">Já pagou</th><th className="r">Ainda deve</th></tr></thead>
                  <tbody>
                    {s.byMember.map((b) => (
                      <tr key={b.member.userId}><td>{b.member.name}</td><td className="r"><Money cents={b.paidCents} /></td><td className="r"><Money cents={b.owedCents} /></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="small muted">“Já pagou” soma os pagamentos registrados ou confirmados; contestados e estornados não entram.</p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
