import { describeInstallments, generateInstallments, type Periodicity } from "./installments";
import { formatBRL, parseBRL, parsePercentToBp } from "./money";
import { computeSplit, SplitError, type SplitMethod, type SplitParticipantInput } from "./split";

export interface DebtDraft {
  familyId: string;
  description: string;
  category: string;
  principal: number; // centavos
  charges: number; // centavos
  creditor: string;
  /** Membro da família que recebe (dívida entre membros). Vazio = credor de fora. */
  creditorUserId?: string;
  responsibleUserId: string;
  participants: string[];
  splitMethod: SplitMethod;
  installmentCount: number;
  periodicity: Periodicity;
  firstDueDate: string;
  notes: string;
  shares: Record<string, string>; // valores digitados por pessoa (divisão por valor)
  percents: Record<string, string>; // percentuais digitados por pessoa
}

/**
 * Monta a divisão e as parcelas a partir do que foi digitado.
 * Usado no navegador (prévia ao vivo) e de novo no servidor (o que vale).
 */
export function buildDebt(draft: DebtDraft, names: Record<string, string> = {}) {
  const total = draft.principal + draft.charges;
  const ps: SplitParticipantInput[] = draft.participants.map((userId) => {
    const p: SplitParticipantInput = { userId, name: names[userId] };
    if (draft.splitMethod === "amount") {
      const v = parseBRL(draft.shares[userId] ?? "");
      if (v === null) throw new SplitError(`Digite o valor de ${names[userId] ?? "cada pessoa"}.`);
      p.amountCents = v;
    }
    if (draft.splitMethod === "percent") {
      const bp = parsePercentToBp(draft.percents[userId] ?? "");
      if (bp === null) throw new SplitError(`Digite o percentual de ${names[userId] ?? "cada pessoa"} (ex.: 50 ou 33,33).`);
      p.percentBp = bp;
    }
    return p;
  });
  const split = computeSplit(total, draft.splitMethod, ps);
  const installments = generateInstallments({
    totalCents: total,
    count: draft.periodicity === "once" ? 1 : draft.installmentCount,
    periodicity: draft.periodicity,
    firstDueDate: draft.firstDueDate,
  });
  const formula =
    draft.charges > 0
      ? `Total = ${formatBRL(draft.principal)} (valor) + ${formatBRL(draft.charges)} (juros e encargos) = ${formatBRL(total)}.`
      : `Total = ${formatBRL(total)}.`;
  return { total, split, installments, formula, installmentsText: describeInstallments(total, installments) };
}

export function toRpcPayload(draft: DebtDraft, built: ReturnType<typeof buildDebt>) {
  return {
    family_id: draft.familyId,
    description: draft.description,
    category: draft.category,
    principal_cents: draft.principal,
    charges_cents: draft.charges,
    creditor: draft.creditorUserId ? null : draft.creditor || null,
    creditor_user_id: draft.creditorUserId || null,
    // Em dívida entre membros, quem recebe é também quem confirma os pagamentos.
    responsible_user_id: draft.creditorUserId || draft.responsibleUserId,
    split_method: draft.splitMethod,
    installment_count: built.installments.length,
    periodicity: draft.periodicity,
    notes: draft.notes || null,
    participants: built.split.shares.map((s) => ({ user_id: s.userId, share_cents: s.shareCents, percent_bp: s.percentBp })),
    installments: built.installments.map((i) => ({ number: i.number, due_date: i.dueDate, amount_cents: i.amountCents })),
  };
}
