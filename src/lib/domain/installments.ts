import { addDays, addMonths, isIsoDate, type IsoDate } from "./dates";
import { assertCents, formatBRL, type Cents } from "./money";

export type Periodicity = "once" | "weekly" | "biweekly" | "monthly" | "yearly";

export const PERIODICITY_LABELS: Record<Periodicity, string> = {
  once: "Pagamento único",
  weekly: "Semanal",
  biweekly: "Quinzenal (a cada 14 dias)",
  monthly: "Mensal",
  yearly: "Anual",
};

export interface Installment {
  number: number;
  dueDate: IsoDate;
  amountCents: Cents;
}

export class InstallmentError extends Error {}

export function dueDateFor(first: IsoDate, index: number, periodicity: Periodicity): IsoDate {
  const anchor = Number(first.slice(8, 10));
  switch (periodicity) {
    case "once":
      return first;
    case "weekly":
      return addDays(first, 7 * index);
    case "biweekly":
      return addDays(first, 14 * index);
    case "monthly":
      return addMonths(first, index, anchor);
    case "yearly":
      return addMonths(first, 12 * index, anchor);
  }
}

/**
 * Gera as parcelas: total ÷ n arredondado para baixo; os centavos que sobram
 * vão para as primeiras parcelas (1 centavo cada). A soma sempre bate com o total.
 */
export function generateInstallments(args: {
  totalCents: Cents;
  count: number;
  periodicity: Periodicity;
  firstDueDate: IsoDate;
}): Installment[] {
  const { totalCents, count, periodicity, firstDueDate } = args;
  assertCents(totalCents, "total");
  if (totalCents <= 0) throw new InstallmentError("O total precisa ser maior que zero.");
  if (!Number.isInteger(count) || count < 1 || count > 360) {
    throw new InstallmentError("O número de parcelas deve ficar entre 1 e 360.");
  }
  if (periodicity === "once" && count !== 1) {
    throw new InstallmentError("Pagamento único tem apenas 1 parcela.");
  }
  if (count > totalCents) throw new InstallmentError("Há mais parcelas do que centavos no total.");
  if (!isIsoDate(firstDueDate)) throw new InstallmentError("Data do primeiro vencimento inválida.");

  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  return Array.from({ length: count }, (_, i) => ({
    number: i + 1,
    dueDate: dueDateFor(firstDueDate, i, periodicity),
    amountCents: base + (i < remainder ? 1 : 0),
  }));
}

export function describeInstallments(totalCents: Cents, list: Installment[]): string {
  if (list.length === 1) return `Pagamento único de ${formatBRL(totalCents)}.`;
  const base = list[list.length - 1].amountCents;
  const bigger = list.filter((i) => i.amountCents > base).length;
  const head = `${formatBRL(totalCents)} em ${list.length} parcelas de ${formatBRL(base)}`;
  return bigger > 0
    ? `${head}; as ${bigger === 1 ? "primeira parcela fica" : `${bigger} primeiras ficam`} com 1 centavo a mais para fechar o total.`
    : `${head}.`;
}
