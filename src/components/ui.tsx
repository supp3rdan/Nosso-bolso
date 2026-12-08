import type { ReactNode } from "react";
import { formatBRL } from "@/lib/domain/money";
import { DEBT_STATUS_LABELS, PAYMENT_STATUS_LABELS, type DebtStatus, type InstallmentState, type PaymentStatus } from "@/lib/domain/status";

export function Money({ cents, className }: { cents: number; className?: string }) {
  return <span className={`money ${className ?? ""}`}>{formatBRL(cents)}</span>;
}

const ICONS: Record<string, ReactNode> = {
  ok: <path d="M2 6.5 5 9.5 10 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  alert: (
    <>
      <path d="M6 1.5v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="6" cy="10" r="1.2" fill="currentColor" />
    </>
  ),
  half: (
    <>
      <circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6 1.5a4.5 4.5 0 0 1 0 9z" fill="currentColor" />
    </>
  ),
  ring: <circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />,
  x: <path d="M2.5 2.5l7 7m0-7-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
};

const DEBT_ICON: Record<DebtStatus, string> = { paid: "ok", overdue: "alert", partial: "half", pending: "ring", canceled: "x" };
const PAY_ICON: Record<PaymentStatus, string> = { confirmed: "ok", registered: "half", disputed: "alert", reversed: "x" };
const INST: Record<InstallmentState, [string, string, string]> = {
  paid: ["paid", "Paga", "ok"],
  partial: ["partial", "Parcial", "half"],
  open: ["open", "Em aberto", "ring"],
  overdue: ["overdue", "Atrasada", "alert"],
};

function Badge({ cls, label, icon }: { cls: string; label: string; icon: string }) {
  return (
    <span className={`badge s-${cls}`}>
      <svg viewBox="0 0 12 12" aria-hidden="true">{ICONS[icon]}</svg>
      {label}
    </span>
  );
}

export const DebtBadge = ({ status }: { status: DebtStatus }) => <Badge cls={status} label={DEBT_STATUS_LABELS[status]} icon={DEBT_ICON[status]} />;
export const PaymentBadge = ({ status }: { status: PaymentStatus }) => <Badge cls={status} label={PAYMENT_STATUS_LABELS[status]} icon={PAY_ICON[status]} />;
export const InstallmentBadge = ({ state }: { state: InstallmentState }) => <Badge cls={INST[state][0]} label={INST[state][1]} icon={INST[state][2]} />;
export const EstimatedBadge = () => <Badge cls="estimated" label="Estimado" icon="ring" />;

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

export function Notice({ kind, children }: { kind: "ok" | "err" | "warn" | "info"; children: ReactNode }) {
  return (
    <div className={`notice ${kind}`} role={kind === "err" ? "alert" : "status"}>
      {children}
    </div>
  );
}
