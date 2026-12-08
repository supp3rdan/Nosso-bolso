/**
 * Estimativa aproximada do próximo mês. Separa o que é CERTO (parcelas já
 * agendadas) do que é ESTIMADO (novas despesas, pela mediana do histórico).
 */
export interface MonthlyTotal {
  month: string; // AAAA-MM
  cents: number;
}

export interface Forecast {
  month: string;
  scheduledCents: number;
  estimatedNewCents: number | null;
  rangeLowCents: number | null;
  rangeHighCents: number | null;
  basisMonths: number;
  explanation: string;
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function nextMonthKey(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** monthsOfNewDebts: total de dívidas novas registradas por mês (meses completos, até o atual exclusive). */
export function forecastNextMonth(args: {
  currentMonth: string;
  monthsOfNewDebts: MonthlyTotal[];
  scheduledNextMonthCents: number;
}): Forecast {
  const month = nextMonthKey(args.currentMonth);
  const recent = args.monthsOfNewDebts
    .filter((m) => m.month < args.currentMonth)
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-6);
  if (recent.length < 3) {
    return {
      month,
      scheduledCents: args.scheduledNextMonthCents,
      estimatedNewCents: null,
      rangeLowCents: null,
      rangeHighCents: null,
      basisMonths: recent.length,
      explanation: "Ainda não há histórico suficiente (mínimo de 3 meses) para estimar novas despesas. O valor mostrado é só o que já está agendado.",
    };
  }
  const values = recent.map((m) => m.cents);
  return {
    month,
    scheduledCents: args.scheduledNextMonthCents,
    estimatedNewCents: median(values),
    rangeLowCents: Math.min(...values),
    rangeHighCents: Math.max(...values),
    basisMonths: recent.length,
    explanation: `Estimativa aproximada: mediana das novas despesas dos últimos ${recent.length} meses, com a faixa entre o menor e o maior mês. Não é garantia.`,
  };
}
