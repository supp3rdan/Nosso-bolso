import Link from "next/link";
import { notFound } from "next/navigation";
import { AttachmentForm, CancelDebtForm, EditDetailsForm, EditSplitForm, PaymentForm, ReviewButtons } from "@/components/debt-actions";
import { DebtBadge, InstallmentBadge, Money, Notice, PaymentBadge } from "@/components/ui";
import { describeAudit, formatDateTimeBR, type AuditRow } from "@/lib/audit";
import { requireFamily, UUID_RE } from "@/lib/auth";
import { loadFamilyData } from "@/lib/data/family";
import { categoryLabel } from "@/lib/domain/categories";
import { formatDateBR } from "@/lib/domain/dates";
import { PERIODICITY_LABELS, type Periodicity } from "@/lib/domain/installments";
import { formatBp } from "@/lib/domain/money";
import { SPLIT_METHOD_LABELS } from "@/lib/domain/split";

export const metadata = { title: "Dívida" };

export default async function Page({ params, searchParams }: { params: Promise<{ familyId: string; debtId: string }>; searchParams: Promise<{ criada?: string }> }) {
  const { familyId, debtId } = await params;
  const sp = await searchParams;
  if (!UUID_RE.test(debtId)) notFound();
  const { supabase, family, user, profile, isAdmin } = await requireFamily(familyId);
  const { debts, members, today } = await loadFamilyData(supabase, family.id, profile.timezone, debtId);
  const view = debts[0];
  if (!view) notFound();
  const { debt, state, payments, balances, participants } = view;
  const base = `/f/${family.id}`;
  const name = (id: string) => members.find((m) => m.userId === id)?.name ?? "Pessoa removida";
  const isMemberCreditor = !!debt.creditor_user_id && debt.creditor_user_id === user.id;
  // Dívida entre membros: só quem recebe gerencia. Credor de fora: admin ou quem criou.
  const canManage = debt.creditor_user_id ? isMemberCreditor : isAdmin || debt.created_by === user.id;
  const canCancel = debt.creditor_user_id ? isMemberCreditor : isAdmin;
  // Quem pode constar como pagador: envolvidos na dívida (e nunca quem recebe, em dívida entre membros).
  const payers = members
    .filter((m) =>
      debt.creditor_user_id
        ? m.userId !== debt.creditor_user_id && view.participants.some((p) => p.user_id === m.userId)
        : m.userId === debt.responsible_user_id || view.participants.some((p) => p.user_id === m.userId),
    )
    .map((m) => ({ userId: m.userId, name: m.name }));
  const canceled = state.status === "canceled";

  const [{ data: audit }, { data: attachments }] = await Promise.all([
    supabase
      .from("audit_log")
      .select("id, actor_id, entity, entity_id, action, old_data, new_data, created_at")
      .eq("family_id", family.id)
      .or(`entity_id.eq.${debt.id},new_data->>debt_id.eq.${debt.id}`)
      .order("created_at", { ascending: false })
      .limit(60),
    supabase.from("debt_attachments").select("id, storage_path, file_name, created_at").eq("debt_id", debt.id),
  ]);
  const signed = await Promise.all(
    (attachments ?? []).map(async (a) => {
      const { data } = await supabase.storage.from("debt-attachments").createSignedUrl(a.storage_path, 300);
      return { ...a, url: data?.signedUrl ?? null };
    }),
  );
  // Agrupa a auditoria por evento (a criação gera uma linha por parcela e por participante).
  const auditRows = ((audit ?? []) as AuditRow[]).filter((r) => !(r.entity === "installments" && r.action === "insert"));

  const openInstallments = state.installments.filter((i) => i.state !== "paid");

  return (
    <div className="stack">
      {sp.criada && <Notice kind="ok"><p>Dívida registrada. A divisão e as parcelas estão abaixo.</p></Notice>}
      <div>
        <p className="small"><Link href={`${base}/dividas`}>← Dívidas</Link></p>
        <div className="page-head" style={{ marginBottom: 8 }}>
          <h1>{debt.description}</h1>
          <DebtBadge status={state.status} />
        </div>
        <p className="muted">
          {categoryLabel(debt.category)}
          {debt.creditor_user_id
            ? ` · quem recebe: ${name(debt.creditor_user_id)} (membro da família)`
            : `${debt.creditor ? ` · credor: ${debt.creditor}` : ""} · quem paga o credor: ${name(debt.responsible_user_id)}`}{" "}· registrada por {name(debt.created_by)} em {formatDateBR(view.createdOn)}
        </p>
        {canceled && <Notice kind="info"><p>Cancelada: {debt.cancel_reason}</p></Notice>}
      </div>

      <section className="hero" aria-label="Resumo">
        <div>
          <div className="hero-label">Falta pagar</div>
          <div className="hero-value"><Money cents={canceled ? 0 : state.remainingCents} /></div>
          <p className="small muted" style={{ marginTop: 8 }}>
            Total <Money cents={state.totalCents} />
            {debt.charges_cents > 0 && <> (valor <Money cents={debt.principal_cents} /> + juros/encargos <Money cents={debt.charges_cents} />)</>}
            {" "}· {debt.installment_count}× {PERIODICITY_LABELS[debt.periodicity as Periodicity]?.toLowerCase()}
          </p>
        </div>
        <dl className="facts">
          <div className="is-paid"><dt>Pago</dt><dd><Money cents={state.paidCents} /></dd></div>
          <div className="is-over"><dt>Atrasado</dt><dd><Money cents={state.overdueCents} /></dd></div>
          <div><dt>Próximo vencimento</dt><dd>{state.nextDue ? formatDateBR(state.nextDue.dueDate) : "—"}</dd></div>
          <div><dt>Divisão</dt><dd style={{ fontSize: "1rem" }}>{SPLIT_METHOD_LABELS[debt.split_method]}</dd></div>
        </dl>
      </section>

      <section className="panel" aria-labelledby="partes">
        <h2 id="partes">Parte de cada pessoa</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Pessoa</th><th className="r">Parte</th><th className="r">Já pagou</th><th className="r">Falta</th></tr></thead>
            <tbody>
              {balances.filter((b) => b.shareCents > 0 || b.paidCents > 0).map((b) => {
                const pt = participants.find((p) => p.user_id === b.userId);
                return (
                  <tr key={b.userId}>
                    <td>{name(b.userId)}{pt?.percent_bp != null ? <span className="muted small"> ({formatBp(pt.percent_bp)})</span> : null}</td>
                    <td className="r"><Money cents={b.shareCents} /></td>
                    <td className="r"><Money cents={b.paidCents} /></td>
                    <td className="r">
                      <Money cents={b.owedCents} />
                      {b.aheadCents > 0 && <div className="small muted">adiantou <Money cents={b.aheadCents} /></div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {canManage && !canceled && (
          <details className="disclosure">
            <summary>Alterar a divisão</summary>
            <EditSplitForm
              familyId={family.id}
              debtId={debt.id}
              totalCents={state.totalCents}
              members={members.filter((m) => m.userId !== debt.creditor_user_id).map((m) => ({ userId: m.userId, name: m.name }))}
              current={participants.map((p) => ({ userId: p.user_id, shareCents: p.share_cents, percentBp: p.percent_bp }))}
              method={debt.split_method}
            />
          </details>
        )}
      </section>

      <div className="grid-2">
        <section className="panel" aria-labelledby="parcelas">
          <h2 id="parcelas">Parcelas</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Nº</th><th>Vencimento</th><th className="r">Valor</th><th>Situação</th></tr></thead>
              <tbody>
                {state.installments.map((i) => (
                  <tr key={i.id}>
                    <td className="num">{i.number}</td>
                    <td className="num">{formatDateBR(i.dueDate)}</td>
                    <td className="r">
                      <Money cents={i.amountCents} />
                      {i.state === "partial" && <div className="small muted">pago <Money cents={i.paidCents} /></div>}
                    </td>
                    <td>{canceled ? "—" : <InstallmentBadge state={i.state} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel" aria-labelledby="pagar">
          <h2 id="pagar">Registrar pagamento</h2>
          {canceled ? (
            <p className="muted">Dívida cancelada: não recebe pagamentos.</p>
          ) : state.remainingCents <= 0 ? (
            <p>Tudo pago. 🎉</p>
          ) : (
            <PaymentForm
              familyId={family.id}
              debtId={debt.id}
              members={payers}
              defaultPayer={payers.some((p) => p.userId === user.id) ? user.id : (payers[0]?.userId ?? user.id)}
              remainingCents={state.remainingCents}
              today={today}
              installments={openInstallments.map((i) => ({
                id: i.id!,
                number: i.number,
                remainingCents: i.amountCents - i.paidCents,
                label: `Parcela ${i.number} · ${formatDateBR(i.dueDate)}${i.state === "overdue" ? " (atrasada)" : ""}`,
              }))}
            />
          )}
        </section>
      </div>

      <section className="panel" aria-labelledby="pagamentos">
        <h2 id="pagamentos">Pagamentos</h2>
        {payments.length === 0 ? (
          <p className="muted">Nenhum pagamento registrado.</p>
        ) : (
          <ul className="list">
            {payments.map((p) => {
              const counted = p.status === "registered" || p.status === "confirmed";
              return (
                <li key={p.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                  <div className="row-main">
                    <div><strong><Money cents={p.amount_cents} /></strong> · {name(p.payer_id)} · {formatDateBR(p.paid_at)} <PaymentBadge status={p.status} /></div>
                    <div className="meta">
                      Registrado por {name(p.created_by)}{p.note ? ` · ${p.note}` : ""}
                      {p.reviewed_by && ` · revisado por ${name(p.reviewed_by)}${p.review_note ? `: ${p.review_note}` : ""}`}
                      {!counted && " · não conta no saldo"}
                    </div>
                  </div>
                  <ReviewButtons
                    familyId={family.id}
                    debtId={debt.id}
                    paymentId={p.id}
                    canConfirm={(p.status === "registered" || p.status === "disputed") && (debt.creditor_user_id ? isMemberCreditor : isAdmin || (user.id === debt.responsible_user_id && user.id !== p.payer_id && user.id !== p.created_by))}
                    canDispute={(p.status === "registered" || p.status === "confirmed") && user.id !== p.created_by}
                    canReverse={isAdmin && p.status !== "reversed"}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="grid-2">
        <section className="panel" aria-labelledby="anexos">
          <h2 id="anexos">Anexos e observações</h2>
          {debt.notes && <p style={{ whiteSpace: "pre-wrap" }}>{debt.notes}</p>}
          {signed.length > 0 && (
            <ul className="list">
              {signed.map((a) => (
                <li key={a.id}>{a.url ? <a href={a.url} target="_blank" rel="noreferrer">{a.file_name}</a> : a.file_name}</li>
              ))}
            </ul>
          )}
          {!canceled && <AttachmentForm familyId={family.id} debtId={debt.id} />}
          {canManage && (
            <details className="disclosure" style={{ marginTop: 12 }}>
              <summary>{debt.creditor_user_id ? "Editar descrição e categoria" : "Editar descrição, categoria e credor"}</summary>
              <EditDetailsForm familyId={family.id} debtId={debt.id} description={debt.description} category={debt.category} creditor={debt.creditor ?? ""} notes={debt.notes ?? ""} memberCreditor={!!debt.creditor_user_id} />
            </details>
          )}
          {canCancel && !canceled && (
            <details className="disclosure" style={{ marginTop: 12 }}>
              <summary>{isMemberCreditor ? "Cancelar ou perdoar esta dívida" : "Cancelar esta dívida"}</summary>
              <CancelDebtForm familyId={family.id} debtId={debt.id} />
            </details>
          )}
        </section>

        <section className="panel" aria-labelledby="historico">
          <h2 id="historico">Histórico desta dívida</h2>
          <ul className="list small">
            {auditRows.map((r) => (
              <li key={r.id} style={{ display: "block" }}>
                <span className="muted">{formatDateTimeBR(r.created_at, profile.timezone)}</span> · {r.actor_id ? name(r.actor_id) : "Sistema"} {describeAudit(r, name)}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
