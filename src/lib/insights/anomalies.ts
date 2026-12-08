import { addDays, formatDateBR, formatMonthBR, type IsoDate } from "../domain/dates";
import { categoryLabel } from "../domain/categories";
import { formatBRL } from "../domain/money";

export interface InsightAlert {
  kind: "spending" | "late_pattern";
  title: string;
  message: string;
  /** Como o alerta foi calculado, em linguagem simples. */
  basis: string;
}

/**
 * Gastos acima do habitual numa categoria: mês atual > média + 2 desvios-padrão
 * dos meses anteriores (mínimo 4 meses) e pelo menos 50% e R$ 50 acima da média.
 */
export function detectSpendingAnomalies(
  byCategory: Record<string, { month: string; cents: number }[]>,
  currentMonth: string,
): InsightAlert[] {
  const alerts: InsightAlert[] = [];
  for (const [category, series] of Object.entries(byCategory)) {
    const past = series.filter((s) => s.month < currentMonth).slice(-12);
    const current = series.find((s) => s.month === currentMonth)?.cents ?? 0;
    if (past.length < 4 || current === 0) continue;
    const vals = past.map((p) => p.cents);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
    if (current > mean + 2 * sd && current > mean * 1.5 && current - mean >= 5000) {
      alerts.push({
        kind: "spending",
        title: `${categoryLabel(category)} acima do habitual`,
        message: `Em ${formatMonthBR(currentMonth)} foram registrados ${formatBRL(current)} em ${categoryLabel(category)}, acima da média de ${formatBRL(Math.round(mean))}.`,
        basis: `Comparado com os ${past.length} meses anteriores (média + 2 desvios-padrão). Pode ser algo esperado, como uma compra planejada.`,
      });
    }
  }
  return alerts;
}

/** Data em que cada parcela ficou quitada, alocando pagamentos válidos em ordem. */
export function installmentPaidDates(
  installments: { number: number; dueDate: IsoDate; amountCents: number }[],
  payments: { paidAt: IsoDate; amountCents: number }[],
): (IsoDate | null)[] {
  const pays = [...payments].sort((a, b) => a.paidAt.localeCompare(b.paidAt));
  const inst = [...installments].sort((a, b) => a.number - b.number);
  const out: (IsoDate | null)[] = [];
  let pi = 0;
  let cumulativePaid = 0;
  let cumulativeDue = 0;
  for (const i of inst) {
    cumulativeDue += i.amountCents;
    while (cumulativePaid < cumulativeDue && pi < pays.length) cumulativePaid += pays[pi++].amountCents;
    out.push(cumulativePaid >= cumulativeDue ? pays[pi - 1].paidAt : null);
  }
  return out;
}

/**
 * Padrão de atraso de uma DÍVIDA (não de uma pessoa): pelo menos 3 das últimas
 * 4 parcelas vencidas foram quitadas depois do vencimento ou seguem em aberto.
 */
export function detectLatePattern(
  debt: { description: string; installments: { number: number; dueDate: IsoDate; amountCents: number }[] },
  payments: { paidAt: IsoDate; amountCents: number }[],
  today: IsoDate,
): InsightAlert | null {
  const dates = installmentPaidDates(debt.installments, payments);
  const due = debt.installments
    .map((i, idx) => ({ ...i, paidOn: dates[idx] }))
    .filter((i) => i.dueDate < today)
    .slice(-4);
  if (due.length < 3) return null;
  const late = due.filter((i) => i.paidOn === null || i.paidOn > i.dueDate);
  if (late.length < 3) return null;
  const typicalDay = Number(due[due.length - 1].dueDate.slice(8));
  return {
    kind: "late_pattern",
    title: `Vencimentos de "${debt.description}" costumam passar`,
    message: `${late.length} das últimas ${due.length} parcelas foram quitadas depois do vencimento ou ainda estão em aberto. Talvez ajude combinar com o credor um vencimento diferente do dia ${typicalDay}, ou ativar lembretes com mais antecedência.`,
    basis: `Parcelas vencidas até ${formatDateBR(addDays(today, -1))} comparadas com as datas dos pagamentos registrados.`,
  };
}
