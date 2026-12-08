import Link from "next/link";
import { MonthlyBars } from "@/components/bar-chart";
import { DebtBadge, Empty, EstimatedBadge, Money, Notice } from "@/components/ui";
import { requireFamily } from "@/lib/auth";
import { categoryMonthly, loadFamilyData, monthlyHistory, summarize } from "@/lib/data/family";
import { memberLedger } from "@/lib/domain/ledger";
import { formatDateBR, monthKey } from "@/lib/domain/dates";
import { detectLatePattern, detectSpendingAnomalies } from "@/lib/insights/anomalies";
import { forecastNextMonth, nextMonthKey } from "@/lib/insights/forecast";
import { INSIGHTS_DISCLAIMER, safeInsight, suggestPaymentOrder } from "@/lib/insights/suggestions";
import { formatMonthBR } from "@/lib/domain/dates";

export const metadata = { title: "Painel" };

export default async function Dashboard({ params, searchParams }: { params: Promise<{ familyId: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { familyId } = await params;
  const sp = await searchParams;
  const { supabase, family, user, profile, isAdmin } = await requireFamily(familyId);
  const { debts, members, today } = await loadFamilyData(supabase, family.id, profile.timezone);
  // Dívidas em que eu sou quem recebe não entram no "saldo a pagar": aparecem em "Entre vocês".
  const s = summarize(debts.filter((d) => d.debt.creditor_user_id !== user.id), members, today);
  const sAll = summarize(debts, members, today);
  const ledger = memberLedger(
    debts.map((d) => ({ creditorUserId: d.debt.creditor_user_id, canceled: d.state.status === "canceled", balances: d.balances })),
    user.id,
  );
  const history = monthlyHistory(debts, 6, today);
  const base = `/f/${family.id}`;
  const name = (id: string) => members.find((m) => m.userId === id)?.name ?? "Pessoa removida";
  const me = s.byMember.find((b) => b.member.userId === user.id);

  // Sugestões: opcionais e protegidas — se algo falhar, o painel segue normal.
  const thisMonth = monthKey(today);
  const monthKeys = monthlyHistory(debts, 12, today).map((h) => h.month);
  const forecast = family.insights_enabled
    ? safeInsight(() => {
        const next = nextMonthKey(thisMonth);
        return forecastNextMonth({
          currentMonth: thisMonth,
          scheduledNextMonthCents: s.allOpenInstallments.filter((u) => monthKey(u.installment.dueDate) === next).reduce((a, u) => a + u.remainingCents, 0),
          monthsOfNewDebts: monthlyHistory(debts, 12, today).map((h) => ({ month: h.month, cents: h.registeredCents })),
        });
      }, null)
    : null;
  const alerts = family.insights_enabled
    ? safeInsight(
        () => [
          ...detectSpendingAnomalies(categoryMonthly(debts, monthKeys), thisMonth),
          ...debts
            .filter((d) => d.state.status !== "canceled" && d.state.status !== "paid")
            .map((d) =>
              detectLatePattern(
                { description: d.debt.description, installments: d.state.installments },
                d.payments.filter((p) => p.status === "registered" || p.status === "confirmed").map((p) => ({ paidAt: p.paid_at, amountCents: p.amount_cents })),
                today,
              ),
            )
            .filter((a) => a !== null),
        ],
        [],
      )
    : [];
  const order = family.insights_enabled
    ? safeInsight(
        () =>
          suggestPaymentOrder(
            s.allOpenInstallments.slice(0, 20).map((u) => ({
              debtId: u.debt.id,
              description: u.debt.description,
              installmentNumber: u.installment.number,
              dueDate: u.installment.dueDate,
              remainingCents: u.remainingCents,
              hasCharges: u.debt.charges_cents > 0,
            })),
            today,
          ).slice(0, 3),
        [],
      )
    : [];

  if (debts.length === 0) {
    return (
      <div className="stack">
        {sp.nova && <Notice kind="ok"><p>Família criada. Próximos passos: convide as pessoas e registre a primeira dívida.</p></Notice>}
        {sp.bemvindo && <Notice kind="ok"><p>Você entrou na família {family.name}.</p></Notice>}
        <h1>Painel</h1>
        <Empty
          title="Nenhuma dívida registrada ainda"
          action={
            <div className="actions" style={{ justifyContent: "center" }}>
              <Link className="btn" href={`${base}/dividas/nova`}>Registrar a primeira dívida</Link>
              {isAdmin && <Link className="btn secondary" href={`${base}/membros`}>Convidar pessoas</Link>}
            </div>
          }
        >
          Comece pelo que a casa já deve: aluguel, cartão, uma compra parcelada. O painel se monta sozinho a partir daí.
        </Empty>
      </div>
    );
  }

  const paidPct = s.totalCents ? (s.paidCents / s.totalCents) * 100 : 0;
  const overPct = s.totalCents ? (s.overdueCents / s.totalCents) * 100 : 0;

  return (
    <div className="stack">
      {sp.bemvindo && <Notice kind="ok"><p>Você entrou na família {family.name}.</p></Notice>}
      <div className="page-head">
        <h1>Painel</h1>
        <Link className="btn" href={`${base}/dividas/nova`}>Registrar dívida</Link>
      </div>

      <section className="hero" aria-labelledby="saldo">
        <div>
          <div className="hero-label" id="saldo">Saldo restante das dívidas que você divide ou paga</div>
          <div className="hero-value money"><Money cents={s.remainingCents} /></div>
          <div className="progress" role="img" aria-label={`${Math.round(paidPct)}% do total já foi pago; ${Math.round(overPct)}% está atrasado.`}>
            <span className="p-paid" style={{ width: `${paidPct}%` }} />
            <span className="p-over" style={{ width: `${overPct}%` }} />
          </div>
          <p className="small muted">
            <Money cents={s.paidCents} /> pagos de <Money cents={s.totalCents} /> registrados em {s.openCount} {s.openCount === 1 ? "dívida aberta" : "dívidas abertas"}.
          </p>
          {me && (
            <p className="small">
              Sua parte em aberto: <strong><Money cents={me.owedCents} /></strong>
            </p>
          )}
        </div>
        <dl className="facts">
          <div className="is-paid"><dt>Pago</dt><dd><Money cents={s.paidCents} /></dd></div>
          <div><dt>Pendente</dt><dd><Money cents={s.remainingCents - s.overdueCents} /></dd></div>
          <div className="is-over"><dt>Atrasado</dt><dd><Money cents={s.overdueCents} /></dd></div>
          <div className="is-est">
            <dt>Previsto para {forecast ? formatMonthBR(forecast.month) : "o próximo mês"}</dt>
            <dd>{forecast ? <Money cents={forecast.scheduledCents} /> : "—"}</dd>
          </div>
        </dl>
      </section>

      {s.overdueInstallments.length > 0 && (
        <section className="panel" aria-labelledby="atrasadas" style={{ borderColor: "var(--danger)" }}>
          <h2 id="atrasadas">Parcelas atrasadas</h2>
          <ul className="list">
            {s.overdueInstallments.slice(0, 6).map((u) => (
              <li key={u.installment.id}>
                <div className="row-main">
                  <Link className="title" href={`${base}/dividas/${u.debt.id}`}>{u.debt.description}</Link>
                  <div className="meta">Parcela {u.installment.number} · venceu em {formatDateBR(u.installment.dueDate)} · {u.debt.creditor_user_id ? `quem recebe: ${name(u.debt.creditor_user_id)}` : `responsável: ${name(u.debt.responsible_user_id)}`}</div>
                </div>
                <div className="row-end"><Money cents={u.remainingCents} /></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ledger.byPerson.length > 0 && (
        <section className="panel" aria-labelledby="entrevoces">
          <h2 id="entrevoces">Entre vocês</h2>
          <dl className="facts">
            <div className="is-over"><dt>Você deve</dt><dd><Money cents={ledger.iOweCents} /></dd></div>
            <div className="is-paid"><dt>Te devem</dt><dd><Money cents={ledger.owedToMeCents} /></dd></div>
          </dl>
          <ul className="list">
            {ledger.byPerson.map((l) => (
              <li key={l.userId}>
                <div className="row-main">
                  <span className="title">
                    {l.netCents > 0 ? `${name(l.userId)} te deve` : l.netCents < 0 ? `Você deve a ${name(l.userId)}` : `Você e ${name(l.userId)} estão quites`}
                  </span>
                  {l.iOweCents > 0 && l.owesMeCents > 0 && (
                    <div className="meta">
                      Você deve <Money cents={l.iOweCents} /> e {name(l.userId)} te deve <Money cents={l.owesMeCents} />
                    </div>
                  )}
                </div>
                <div className="row-end"><Money cents={Math.abs(l.netCents)} /></div>
              </li>
            ))}
          </ul>
          <p className="small muted">Considera só dívidas em que quem recebe é alguém da família. Veja cada uma em <Link href={`${base}/dividas`}>Dívidas</Link>.</p>
        </section>
      )}

      <div className="grid-2">
        <section className="panel" aria-labelledby="proximos">
          <h2 id="proximos">Próximos vencimentos</h2>
          {s.upcoming.length === 0 ? (
            <p className="muted">Nenhuma parcela em aberto a vencer.</p>
          ) : (
            <ul className="list">
              {s.upcoming.map((u) => (
                <li key={u.installment.id}>
                  <div className="row-main">
                    <Link className="title" href={`${base}/dividas/${u.debt.id}`}>{u.debt.description}</Link>
                    <div className="meta">Parcela {u.installment.number} de {u.debt.installment_count} · {formatDateBR(u.installment.dueDate)}</div>
                  </div>
                  <div className="row-end"><Money cents={u.remainingCents} /></div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel" aria-labelledby="pormembro">
          <h2 id="pormembro">Quanto cada pessoa ainda deve</h2>
          <ul className="list">
            {sAll.byMember.map((b) => {
              const max = Math.max(1, ...sAll.byMember.map((x) => x.owedCents));
              return (
                <li key={b.member.userId} style={{ display: "block" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                    <span className="title">{b.member.name}{b.member.userId === user.id ? " (você)" : ""}</span>
                    <Money cents={b.owedCents} />
                  </div>
                  <div className="hbar" aria-hidden="true" style={{ marginTop: 6 }}><span style={{ width: `${(b.owedCents / max) * 100}%` }} /></div>
                  <div className="meta">Já pagou <Money cents={b.paidCents} /></div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <section className="panel" aria-labelledby="mensal">
        <h2 id="mensal">Últimos 6 meses</h2>
        <MonthlyBars
          title="Dívidas registradas e pagamentos por mês"
          a="Dívidas registradas"
          b="Pagamentos"
          rows={history.map((h) => ({ month: h.month, a: h.registeredCents, b: h.paidCents }))}
        />
      </section>

      <div className="grid-2">
        <section className="panel" aria-labelledby="recentes">
          <h2 id="recentes">Pagamentos recentes</h2>
          {s.recentPayments.length === 0 ? (
            <p className="muted">Nenhum pagamento registrado ainda.</p>
          ) : (
            <ul className="list">
              {s.recentPayments.map(({ payment, debt }) => (
                <li key={payment.id}>
                  <div className="row-main">
                    <Link className="title" href={`${base}/dividas/${debt.id}`}>{debt.description}</Link>
                    <div className="meta">{name(payment.payer_id)} · {formatDateBR(payment.paid_at)}{payment.status === "disputed" ? " · contestado" : payment.status === "reversed" ? " · estornado" : ""}</div>
                  </div>
                  <div className="row-end"><Money cents={payment.amount_cents} /></div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {family.insights_enabled && (
          <section className="panel" aria-labelledby="sugestoes">
            <h2 id="sugestoes">Sugestões</h2>
            {forecast && (
              <div style={{ marginBottom: 16 }}>
                <p style={{ marginBottom: 4 }}>
                  <strong>{formatMonthBR(forecast.month)}:</strong> <Money cents={forecast.scheduledCents} /> já agendados
                  {forecast.estimatedNewCents !== null && (
                    <>
                      {" "}+ cerca de <Money cents={forecast.estimatedNewCents} /> em novas despesas <EstimatedBadge />
                    </>
                  )}
                </p>
                <p className="small muted">
                  {forecast.explanation}
                  {forecast.rangeLowCents !== null && forecast.rangeHighCents !== null && (
                    <> Faixa: <Money cents={forecast.rangeLowCents} /> a <Money cents={forecast.rangeHighCents} />.</>
                  )}
                </p>
              </div>
            )}
            {alerts.map((a, i) => (
              <div key={i} className="notice warn">
                <p><strong>{a.title}</strong></p>
                <p>{a.message}</p>
                <p className="small muted">{a.basis}</p>
              </div>
            ))}
            {order.length > 0 && (
              <>
                <h3>Uma ordem possível para pagar</h3>
                <ol style={{ paddingLeft: 20, margin: "0 0 8px" }}>
                  {order.map((o) => (
                    <li key={`${o.debtId}-${o.installmentNumber}`}>
                      {o.description} (parcela {o.installmentNumber}): <span className="muted">{o.reason}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
            <p className="small muted">{INSIGHTS_DISCLAIMER}</p>
          </section>
        )}
      </div>

      {s.overdue.length > 0 && (
        <p className="small muted">
          {s.overdue.length} {s.overdue.length === 1 ? "dívida está" : "dívidas estão"} com situação <DebtBadge status="overdue" />.{" "}
          <Link href={`${base}/dividas?status=overdue`}>Ver todas</Link>
        </p>
      )}
    </div>
  );
}
