import type { MemberBalance } from "./status";

/** O mínimo de uma dívida que o cálculo precisa (puro, sem banco). */
export interface LedgerDebt {
  creditorUserId: string | null; // membro que recebe; null = credor de fora
  canceled: boolean;
  balances: Pick<MemberBalance, "userId" | "owedCents">[];
}

export interface LedgerLine {
  userId: string;
  iOweCents: number; // quanto eu devo a esta pessoa
  owesMeCents: number; // quanto esta pessoa me deve
  netCents: number; // positivo = ela me deve; negativo = eu devo a ela
}

/**
 * Dívidas entre membros (credor = alguém da família), do ponto de vista de `me`:
 * quanto eu devo, quanto me devem e o saldo com cada pessoa.
 * Só conta dívidas não canceladas e o que ainda falta pagar de cada parte.
 */
export function memberLedger(debts: LedgerDebt[], me: string) {
  const lines = new Map<string, LedgerLine>();
  const line = (userId: string) => {
    let l = lines.get(userId);
    if (!l) lines.set(userId, (l = { userId, iOweCents: 0, owesMeCents: 0, netCents: 0 }));
    return l;
  };
  for (const d of debts) {
    const creditor = d.creditorUserId;
    if (!creditor || d.canceled) continue;
    for (const b of d.balances) {
      if (b.owedCents <= 0 || b.userId === creditor) continue;
      if (creditor === me) line(b.userId).owesMeCents += b.owedCents;
      else if (b.userId === me) line(creditor).iOweCents += b.owedCents;
    }
  }
  const byPerson = [...lines.values()]
    .map((l) => ({ ...l, netCents: l.owesMeCents - l.iOweCents }))
    .sort((a, b) => Math.abs(b.netCents) - Math.abs(a.netCents));
  return {
    iOweCents: byPerson.reduce((s, l) => s + l.iOweCents, 0),
    owedToMeCents: byPerson.reduce((s, l) => s + l.owesMeCents, 0),
    byPerson,
  };
}
