import type { IsoDate } from "./dates";
import type { Cents } from "./money";

export type PaymentStatus = "registered" | "confirmed" | "disputed" | "reversed";
export type DebtStatus = "pending" | "partial" | "paid" | "overdue" | "canceled";
export type InstallmentState = "paid" | "partial" | "open" | "overdue";

export const COUNTED_PAYMENT_STATUSES: readonly PaymentStatus[] = ["registered", "confirmed"];

export const DEBT_STATUS_LABELS: Record<DebtStatus, string> = {
  pending: "Pendente",
  partial: "Parcialmente paga",
  paid: "Paga",
  overdue: "Atrasada",
  canceled: "Cancelada",
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  registered: "Registrado",
  confirmed: "Confirmado",
  disputed: "Contestado",
  reversed: "Estornado",
};

export interface PaymentLike {
  amountCents: Cents;
  status: PaymentStatus;
  payerId?: string;
}

export interface InstallmentLike {
  id?: string;
  number: number;
  dueDate: IsoDate;
  amountCents: Cents;
}

export interface InstallmentView extends InstallmentLike {
  paidCents: Cents;
  state: InstallmentState;
}

export interface DebtState {
  totalCents: Cents;
  paidCents: Cents;
  remainingCents: Cents;
  overdueCents: Cents;
  status: DebtStatus;
  installments: InstallmentView[];
  nextDue: InstallmentView | null;
}

export function countedPaid(payments: PaymentLike[]): Cents {
  return payments.filter((p) => COUNTED_PAYMENT_STATUSES.includes(p.status)).reduce((a, p) => a + p.amountCents, 0);
}

/**
 * Situação de uma dívida em uma data. Pagamentos válidos (registrados ou confirmados)
 * quitam as parcelas em ordem de vencimento. Contestados e estornados não contam.
 */
export function computeDebtState(args: {
  totalCents: Cents;
  installments: InstallmentLike[];
  payments: PaymentLike[];
  today: IsoDate;
  canceled?: boolean;
}): DebtState {
  const paid = Math.min(countedPaid(args.payments), args.totalCents);
  const sorted = [...args.installments].sort((a, b) => a.number - b.number);
  let left = paid;
  let overdueCents = 0;
  const installments: InstallmentView[] = sorted.map((i) => {
    const covered = Math.min(left, i.amountCents);
    left -= covered;
    let state: InstallmentState;
    if (covered === i.amountCents) state = "paid";
    else if (i.dueDate < args.today) state = "overdue";
    else state = covered > 0 ? "partial" : "open";
    if (state === "overdue") overdueCents += i.amountCents - covered;
    return { ...i, paidCents: covered, state };
  });
  const remainingCents = args.totalCents - paid;
  let status: DebtStatus;
  if (args.canceled) status = "canceled";
  else if (remainingCents <= 0) status = "paid";
  else if (overdueCents > 0) status = "overdue";
  else if (paid > 0) status = "partial";
  else status = "pending";
  return {
    totalCents: args.totalCents,
    paidCents: paid,
    remainingCents,
    overdueCents: args.canceled ? 0 : overdueCents,
    status,
    installments,
    nextDue: args.canceled ? null : (installments.find((i) => i.state !== "paid") ?? null),
  };
}

export interface MemberBalance {
  userId: string;
  shareCents: Cents;
  paidCents: Cents;
  owedCents: Cents; // quanto ainda falta da parte da pessoa
  aheadCents: Cents; // quanto pagou além da própria parte (adiantou pelos outros)
}

/** Quanto cabe a cada pessoa e quanto ela já pagou (somente pagamentos válidos). */
export function memberBalances(
  participants: { userId: string; shareCents: Cents }[],
  payments: (PaymentLike & { payerId: string })[],
): MemberBalance[] {
  const paidBy = new Map<string, number>();
  for (const p of payments) {
    if (!COUNTED_PAYMENT_STATUSES.includes(p.status)) continue;
    paidBy.set(p.payerId, (paidBy.get(p.payerId) ?? 0) + p.amountCents);
  }
  return participants.map((pt) => {
    const paidCents = paidBy.get(pt.userId) ?? 0;
    return {
      userId: pt.userId,
      shareCents: pt.shareCents,
      paidCents,
      owedCents: Math.max(pt.shareCents - paidCents, 0),
      aheadCents: Math.max(paidCents - pt.shareCents, 0),
    };
  });
}
