import { formatDateBR, type IsoDate } from "../domain/dates";
import { formatBRL } from "../domain/money";

export interface OpenItem {
  debtId: string;
  description: string;
  installmentNumber: number;
  dueDate: IsoDate;
  remainingCents: number;
  hasCharges: boolean;
}

export interface OrderedSuggestion extends OpenItem {
  reason: string;
}

/**
 * Sugestão de ordem para organizar pagamentos: atrasadas primeiro (mais antigas antes),
 * depois por vencimento. Não movimenta dinheiro nem altera dívidas.
 */
export function suggestPaymentOrder(items: OpenItem[], today: IsoDate): OrderedSuggestion[] {
  return [...items]
    .sort((a, b) => {
      const ao = a.dueDate < today ? 0 : 1;
      const bo = b.dueDate < today ? 0 : 1;
      return ao - bo || a.dueDate.localeCompare(b.dueDate) || Number(b.hasCharges) - Number(a.hasCharges);
    })
    .map((i) => ({
      ...i,
      reason:
        i.dueDate < today
          ? `Venceu em ${formatDateBR(i.dueDate)}; faltam ${formatBRL(i.remainingCents)}.`
          : `Vence em ${formatDateBR(i.dueDate)}.${i.hasCharges ? " Tem juros ou encargos: atrasar pode encarecer." : ""}`,
    }));
}

export const INSIGHTS_DISCLAIMER =
  "Sugestões automáticas e aproximadas, calculadas só com os dados desta família. Não são aconselhamento financeiro profissional.";

/** Executa um cálculo de sugestão sem nunca derrubar a página. */
export function safeInsight<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch (err) {
    console.warn("[insights] cálculo ignorado:", err);
    return fallback;
  }
}
