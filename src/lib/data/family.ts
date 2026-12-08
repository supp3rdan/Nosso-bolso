import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { monthKey, todayInTimeZone, type IsoDate } from "../domain/dates";
import {
  computeDebtState,
  COUNTED_PAYMENT_STATUSES,
  memberBalances,
  type DebtState,
  type DebtStatus,
  type MemberBalance,
  type PaymentStatus,
} from "../domain/status";

export interface Member {
  userId: string;
  name: string;
  email: string | null;
  role: "admin" | "member";
  joinedAt: string;
}

export interface DebtRow {
  id: string;
  family_id: string;
  description: string;
  category: string;
  principal_cents: number;
  charges_cents: number;
  creditor: string | null;
  creditor_user_id: string | null;
  responsible_user_id: string;
  split_method: "equal" | "amount" | "percent";
  installment_count: number;
  periodicity: string;
  first_due_date: string;
  notes: string | null;
  created_by: string;
  created_at: string;
  canceled_at: string | null;
  cancel_reason: string | null;
}

export interface InstallmentRow {
  id: string;
  debt_id: string;
  number: number;
  due_date: string;
  amount_cents: number;
}

export interface PaymentRow {
  id: string;
  debt_id: string;
  installment_id: string | null;
  payer_id: string;
  amount_cents: number;
  paid_at: string;
  status: PaymentStatus;
  note: string | null;
  created_by: string;
  created_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
}

export interface ParticipantRow {
  debt_id: string;
  user_id: string;
  share_cents: number;
  percent_bp: number | null;
}

export interface DebtView {
  debt: DebtRow;
  state: DebtState;
  participants: ParticipantRow[];
  payments: PaymentRow[];
  balances: MemberBalance[];
  createdOn: IsoDate;
}

// bigint chega como número (valores até R$ 1 bi cabem com folga em Number).
const n = (v: unknown) => Number(v);

export async function loadMembers(supabase: SupabaseClient, familyId: string): Promise<Member[]> {
  const { data, error } = await supabase
    .from("family_members")
    .select("user_id, role, joined_at, profiles(full_name, email)")
    .eq("family_id", familyId)
    .order("joined_at");
  if (error) throw error;
  return (data ?? []).map((m) => {
    const p = (Array.isArray(m.profiles) ? m.profiles[0] : m.profiles) as { full_name: string; email: string | null } | null;
    return { userId: m.user_id, role: m.role, joinedAt: m.joined_at, name: p?.full_name ?? "Pessoa", email: p?.email ?? null };
  });
}

/** Carrega e calcula tudo de uma família. O RLS garante que só membros recebem dados. */
export async function loadFamilyData(supabase: SupabaseClient, familyId: string, timezone: string, debtId?: string) {
  let debtsQ = supabase.from("debts").select("*").eq("family_id", familyId);
  let instQ = supabase.from("installments").select("id, debt_id, number, due_date, amount_cents").eq("family_id", familyId);
  let payQ = supabase.from("payments").select("*").eq("family_id", familyId);
  let partQ = supabase.from("debt_participants").select("debt_id, user_id, share_cents, percent_bp").eq("family_id", familyId);
  if (debtId) {
    debtsQ = debtsQ.eq("id", debtId);
    instQ = instQ.eq("debt_id", debtId);
    payQ = payQ.eq("debt_id", debtId);
    partQ = partQ.eq("debt_id", debtId);
  }
  const [members, debtsR, instR, payR, partR] = await Promise.all([
    loadMembers(supabase, familyId),
    debtsQ.order("created_at", { ascending: false }),
    instQ.order("number"),
    payQ.order("paid_at", { ascending: false }).order("created_at", { ascending: false }),
    partQ,
  ]);
  for (const r of [debtsR, instR, payR, partR]) if (r.error) throw r.error;

  const today = todayInTimeZone(timezone);
  const group = <T extends { debt_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.debt_id, [...(m.get(r.debt_id) ?? []), r]);
    return m;
  };
  const installments = group((instR.data ?? []).map((i) => ({ ...i, amount_cents: n(i.amount_cents) }) as InstallmentRow));
  const payments = group((payR.data ?? []).map((p) => ({ ...p, amount_cents: n(p.amount_cents) }) as PaymentRow));
  const participants = group((partR.data ?? []).map((p) => ({ ...p, share_cents: n(p.share_cents) }) as ParticipantRow));

  const debts: DebtView[] = (debtsR.data ?? []).map((raw) => {
    const debt = { ...raw, principal_cents: n(raw.principal_cents), charges_cents: n(raw.charges_cents) } as DebtRow;
    const pays = payments.get(debt.id) ?? [];
    const parts = participants.get(debt.id) ?? [];
    const state = computeDebtState({
      totalCents: debt.principal_cents + debt.charges_cents,
      installments: (installments.get(debt.id) ?? []).map((i) => ({ id: i.id, number: i.number, dueDate: i.due_date, amountCents: i.amount_cents })),
      payments: pays.map((p) => ({ amountCents: p.amount_cents, status: p.status })),
      today,
      canceled: !!debt.canceled_at,
    });
    return {
      debt,
      state,
      payments: pays,
      participants: parts,
      balances: memberBalances(
        parts.map((p) => ({ userId: p.user_id, shareCents: p.share_cents })),
        pays.map((p) => ({ payerId: p.payer_id, amountCents: p.amount_cents, status: p.status })),
      ),
      createdOn: todayInTimeZone(timezone, new Date(debt.created_at)),
    };
  });

  return { members, debts, today };
}

export interface DebtFilters {
  status?: DebtStatus | "";
  category?: string;
  member?: string;
  from?: string;
  to?: string;
}

export function filterDebts(debts: DebtView[], f: DebtFilters): DebtView[] {
  return debts.filter((d) => {
    if (f.status && d.state.status !== f.status) return false;
    if (f.category && d.debt.category !== f.category) return false;
    if (f.member && !d.participants.some((p) => p.user_id === f.member && p.share_cents > 0) && d.debt.responsible_user_id !== f.member) return false;
    if (f.from && d.createdOn < f.from) return false;
    if (f.to && d.createdOn > f.to) return false;
    return true;
  });
}

export function summarize(debts: DebtView[], members: Member[], today: IsoDate) {
  const active = debts.filter((d) => d.state.status !== "canceled");
  const open = active.filter((d) => d.state.status !== "paid");
  const byMember = new Map(members.map((m) => [m.userId, { member: m, owedCents: 0, paidCents: 0 }]));
  for (const d of active) {
    for (const b of d.balances) {
      const row = byMember.get(b.userId);
      if (row) {
        row.owedCents += b.owedCents;
        row.paidCents += b.paidCents;
      }
    }
  }
  const upcoming = open
    .flatMap((d) =>
      d.state.installments
        .filter((i) => i.state !== "paid")
        .map((i) => ({ debt: d.debt, installment: i, remainingCents: i.amountCents - i.paidCents })),
    )
    .sort((a, b) => a.installment.dueDate.localeCompare(b.installment.dueDate));

  const recentPayments = active
    .flatMap((d) => d.payments.map((p) => ({ payment: p, debt: d.debt })))
    .sort((a, b) => b.payment.created_at.localeCompare(a.payment.created_at))
    .slice(0, 6);

  return {
    totalCents: active.reduce((s, d) => s + d.state.totalCents, 0),
    paidCents: active.reduce((s, d) => s + d.state.paidCents, 0),
    remainingCents: open.reduce((s, d) => s + d.state.remainingCents, 0),
    overdueCents: open.reduce((s, d) => s + d.state.overdueCents, 0),
    openCount: open.length,
    overdue: open.filter((d) => d.state.status === "overdue"),
    upcoming: upcoming.filter((u) => u.installment.dueDate >= today).slice(0, 6),
    overdueInstallments: upcoming.filter((u) => u.installment.dueDate < today),
    allOpenInstallments: upcoming,
    byMember: [...byMember.values()],
    recentPayments,
  };
}

/** Histórico mensal: dívidas registradas (pela data de criação) e pagamentos válidos (pela data do pagamento). */
export function monthlyHistory(debts: DebtView[], months = 12, today: IsoDate) {
  const keys: string[] = [];
  const [y, m] = today.split("-").map(Number);
  for (let i = months - 1; i >= 0; i--) {
    const t = y * 12 + (m - 1) - i;
    keys.push(`${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`);
  }
  const rows = new Map(keys.map((k) => [k, { month: k, registeredCents: 0, paidCents: 0, scheduledCents: 0 }]));
  for (const d of debts) {
    if (d.state.status === "canceled") continue;
    const created = rows.get(monthKey(d.createdOn));
    if (created) created.registeredCents += d.state.totalCents;
    for (const p of d.payments) {
      if (!COUNTED_PAYMENT_STATUSES.includes(p.status)) continue;
      const r = rows.get(monthKey(p.paid_at));
      if (r) r.paidCents += p.amount_cents;
    }
    for (const i of d.state.installments) {
      const r = rows.get(monthKey(i.dueDate));
      if (r) r.scheduledCents += i.amountCents;
    }
  }
  return [...rows.values()];
}

/** Total registrado por categoria e mês, com meses sem gasto preenchidos com zero. */
export function categoryMonthly(debts: DebtView[], monthKeys: string[]) {
  const out: Record<string, { month: string; cents: number }[]> = {};
  const acc = new Map<string, Map<string, number>>();
  for (const d of debts) {
    if (d.state.status === "canceled") continue;
    const cat = acc.get(d.debt.category) ?? new Map();
    const k = monthKey(d.createdOn);
    cat.set(k, (cat.get(k) ?? 0) + d.state.totalCents);
    acc.set(d.debt.category, cat);
  }
  for (const [c, m] of acc) out[c] = monthKeys.map((month) => ({ month, cents: m.get(month) ?? 0 }));
  return out;
}

