import { describe, expect, it } from "vitest";
import { detectLatePattern, detectSpendingAnomalies, installmentPaidDates } from "@/lib/insights/anomalies";
import { suggestCategory } from "@/lib/insights/categorize";
import { findPossibleDuplicates } from "@/lib/insights/duplicates";
import { forecastNextMonth } from "@/lib/insights/forecast";
import { safeInsight, suggestPaymentOrder } from "@/lib/insights/suggestions";

describe("sugestão de categoria", () => {
  it("usa o dicionário inicial e explica o porquê", () => {
    const s = suggestCategory("Conta de luz de março");
    expect(s?.category).toBe("contas");
    expect(s?.reason).toContain("luz");
  });

  it("aprende com o histórico da família", () => {
    const history = [
      { description: "Mensalidade do judô do Pedro", category: "educacao" },
      { description: "Judô Pedro dezembro", category: "educacao" },
    ];
    const s = suggestCategory("Judô Pedro janeiro", history);
    expect(s?.category).toBe("educacao");
    expect(s?.reason).toMatch(/Parecida com/);
  });

  it("sem pistas não sugere nada (em vez de chutar)", () => {
    expect(suggestCategory("xyzw qwert")).toBeNull();
    expect(suggestCategory("")).toBeNull();
  });

  it("ignora acentos", () => {
    expect(suggestCategory("Farmácia do bairro")?.category).toBe("saude");
  });
});

describe("possíveis duplicatas", () => {
  const existing = [
    { id: "1", description: "Conta de luz março", totalCents: 18990, date: "2026-03-05" },
    { id: "2", description: "Mercado", totalCents: 18990, date: "2026-01-01" },
  ];
  it("aponta mesmo valor + data próxima + descrição parecida", () => {
    const r = findPossibleDuplicates({ description: "Luz março", totalCents: 18990, date: "2026-03-06" }, existing);
    expect(r.map((x) => x.id)).toEqual(["1"]);
    expect(r[0].reasons).toContain("descrição parecida");
  });
  it("não aponta só por ter o mesmo valor", () => {
    expect(findPossibleDuplicates({ description: "Dentista", totalCents: 18990, date: "2026-06-01" }, existing)).toEqual([]);
  });
});

describe("estimativa do próximo mês", () => {
  it("separa agendado de estimado e mostra faixa", () => {
    const f = forecastNextMonth({
      currentMonth: "2026-12",
      scheduledNextMonthCents: 50000,
      monthsOfNewDebts: [
        { month: "2026-08", cents: 10000 },
        { month: "2026-09", cents: 30000 },
        { month: "2026-10", cents: 20000 },
        { month: "2026-11", cents: 40000 },
        { month: "2026-12", cents: 999999 }, // mês atual incompleto: ignorado
      ],
    });
    expect(f.month).toBe("2027-01");
    expect(f.scheduledCents).toBe(50000);
    expect(f.estimatedNewCents).toBe(25000);
    expect([f.rangeLowCents, f.rangeHighCents]).toEqual([10000, 40000]);
    expect(f.explanation).toMatch(/aproximada/);
  });
  it("com pouco histórico não estima", () => {
    const f = forecastNextMonth({ currentMonth: "2026-12", scheduledNextMonthCents: 0, monthsOfNewDebts: [{ month: "2026-11", cents: 1 }] });
    expect(f.estimatedNewCents).toBeNull();
  });
});

describe("alertas explicáveis", () => {
  it("gasto bem acima da média gera alerta neutro", () => {
    const series = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].map((month, i) => ({ month, cents: 50000 + i * 1000 }));
    const alerts = detectSpendingAnomalies({ mercado: [...series, { month: "2026-12", cents: 150000 }] }, "2026-12");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].message).toContain("Mercado");
    expect(alerts[0].basis).toMatch(/média/);
  });
  it("variação normal não gera alerta", () => {
    const series = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((month) => ({ month, cents: 50000 }));
    expect(detectSpendingAnomalies({ mercado: series }, "2026-12")).toEqual([]);
  });

  const installments = [1, 2, 3, 4].map((n) => ({ number: n, dueDate: `2026-0${n}-10`, amountCents: 100 }));
  it("data de quitação por parcela", () => {
    expect(installmentPaidDates(installments, [{ paidAt: "2026-01-09", amountCents: 150 }, { paidAt: "2026-02-20", amountCents: 50 }]))
      .toEqual(["2026-01-09", "2026-02-20", null, null]);
  });
  it("padrão de atraso fala da dívida, não de pessoas", () => {
    const a = detectLatePattern({ description: "Cartão", installments }, [{ paidAt: "2026-01-15", amountCents: 100 }, { paidAt: "2026-02-15", amountCents: 100 }], "2026-05-01");
    expect(a?.message).toMatch(/das últimas 4 parcelas/);
    expect(a?.message).not.toMatch(/Ana|Bia/);
    expect(detectLatePattern({ description: "Cartão", installments }, [{ paidAt: "2026-01-01", amountCents: 400 }], "2026-05-01")).toBeNull();
  });
});

describe("ordem sugerida e tolerância a falhas", () => {
  it("atrasadas primeiro", () => {
    const r = suggestPaymentOrder(
      [
        { debtId: "a", description: "A", installmentNumber: 1, dueDate: "2026-12-20", remainingCents: 100, hasCharges: false },
        { debtId: "b", description: "B", installmentNumber: 1, dueDate: "2026-12-01", remainingCents: 100, hasCharges: false },
      ],
      "2026-12-08",
    );
    expect(r.map((x) => x.debtId)).toEqual(["b", "a"]);
  });
  it("erro em uma sugestão não derruba a página", () => {
    expect(safeInsight(() => { throw new Error("x"); }, "padrão")).toBe("padrão");
  });
});
