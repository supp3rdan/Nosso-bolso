import { formatBRL } from "./domain/money";
import { PAYMENT_STATUS_LABELS, type PaymentStatus } from "./domain/status";

export interface AuditRow {
  id: number;
  actor_id: string | null;
  entity: string;
  entity_id: string;
  action: "insert" | "update" | "delete";
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
}

const money = (v: unknown) => formatBRL(Number(v ?? 0));

/** Frase legível para cada registro da trilha de auditoria. */
export function describeAudit(r: AuditRow, name: (id: string) => string): string {
  const n = r.new_data ?? {};
  const o = r.old_data ?? {};
  switch (r.entity) {
    case "debts":
      if (r.action === "insert") return `registrou a dívida "${n.description}" de ${money(Number(n.principal_cents) + Number(n.charges_cents))}`;
      if (n.canceled_at && !o.canceled_at) return `cancelou a dívida "${n.description}": ${n.cancel_reason}`;
      if (o.split_method !== n.split_method) return `mudou a forma de divisão de "${n.description}"`;
      return `editou os dados de "${n.description}"`;
    case "debt_participants":
      if (r.action === "insert") return `incluiu ${name(String(n.user_id))} na divisão com ${money(n.share_cents)}`;
      return `alterou a parte de ${name(String(n.user_id))}: ${money(o.share_cents)} → ${money(n.share_cents)}`;
    case "installments":
      return r.action === "insert" ? `gerou a parcela ${n.number} (${money(n.amount_cents)})` : `alterou a parcela ${n.number}`;
    case "payments":
      if (r.action === "insert") return `registrou pagamento de ${money(n.amount_cents)} feito por ${name(String(n.payer_id))}`;
      return `marcou pagamento de ${money(n.amount_cents)} como ${PAYMENT_STATUS_LABELS[n.status as PaymentStatus]?.toLowerCase() ?? n.status}${n.review_note ? `: ${n.review_note}` : ""}`;
    case "family_members":
      if (r.action === "insert") return `${name(String(n.user_id))} entrou na família`;
      if (r.action === "delete") return `${name(String(o.user_id))} saiu da família`;
      return `mudou o papel de ${name(String(n.user_id))} para ${n.role === "admin" ? "administrador" : "membro"}`;
    case "family_invitations":
      if (r.action === "insert") return `criou um convite${n.email ? ` para ${n.email}` : " por link"}`;
      return `convite ${n.status === "accepted" ? "aceito" : n.status === "declined" ? "recusado" : n.status === "revoked" ? "cancelado" : "atualizado"}`;
    case "families":
      return r.action === "insert" ? `criou a família "${n.name}"` : "alterou as configurações da família";
    default:
      return `${r.action} em ${r.entity}`;
  }
}

export function formatDateTimeBR(iso: string, timeZone: string) {
  try {
    return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
  }
}
