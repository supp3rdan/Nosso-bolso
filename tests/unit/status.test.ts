import { describe, expect, it } from "vitest";
import { todayInTimeZone } from "@/lib/domain/dates";
import { generateInstallments } from "@/lib/domain/installments";
import { computeDebtState, memberBalances } from "@/lib/domain/status";

const inst = generateInstallments({ totalCents: 30000, count: 3, periodicity: "monthly", firstDueDate: "2026-01-10" });

describe("situação da dívida", () => {
  it("pendente antes do primeiro vencimento", () => {
    const s = computeDebtState({ totalCents: 30000, installments: inst, payments: [], today: "2026-01-05" });
    expect(s.status).toBe("pending");
    expect(s.nextDue?.number).toBe(1);
  });

  it("no dia do vencimento ainda não está atrasada", () => {
    expect(computeDebtState({ totalCents: 30000, installments: inst, payments: [], today: "2026-01-10" }).status).toBe("pending");
  });

  it("atrasada no dia seguinte ao vencimento", () => {
    const s = computeDebtState({ totalCents: 30000, installments: inst, payments: [], today: "2026-01-11" });
    expect(s.status).toBe("overdue");
    expect(s.overdueCents).toBe(10000);
  });

  it("pagamento parcial cobre parcelas em ordem", () => {
    const s = computeDebtState({
      totalCents: 30000,
      installments: inst,
      payments: [{ amountCents: 15000, status: "registered" }],
      today: "2026-02-01",
    });
    expect(s.status).toBe("partial");
    expect(s.remainingCents).toBe(15000);
    expect(s.installments.map((i) => i.state)).toEqual(["paid", "partial", "open"]);
  });

  it("contestados e estornados não contam no saldo", () => {
    const s = computeDebtState({
      totalCents: 30000,
      installments: inst,
      payments: [
        { amountCents: 10000, status: "confirmed" },
        { amountCents: 10000, status: "disputed" },
        { amountCents: 10000, status: "reversed" },
      ],
      today: "2026-02-15",
    });
    expect(s.paidCents).toBe(10000);
    expect(s.status).toBe("overdue");
  });

  it("quitada", () => {
    const s = computeDebtState({ totalCents: 30000, installments: inst, payments: [{ amountCents: 30000, status: "confirmed" }], today: "2027-01-01" });
    expect(s.status).toBe("paid");
    expect(s.nextDue).toBeNull();
  });

  it("cancelada prevalece e não gera atraso", () => {
    const s = computeDebtState({ totalCents: 30000, installments: inst, payments: [], today: "2027-01-01", canceled: true });
    expect(s.status).toBe("canceled");
    expect(s.overdueCents).toBe(0);
  });
});

describe("saldo por membro", () => {
  it("separa o que falta e o que foi adiantado", () => {
    const r = memberBalances(
      [
        { userId: "a", shareCents: 5000 },
        { userId: "b", shareCents: 5000 },
      ],
      [
        { payerId: "a", amountCents: 7000, status: "registered" },
        { payerId: "b", amountCents: 1000, status: "disputed" },
      ],
    );
    expect(r).toEqual([
      { userId: "a", shareCents: 5000, paidCents: 7000, owedCents: 0, aheadCents: 2000 },
      { userId: "b", shareCents: 5000, paidCents: 0, owedCents: 5000, aheadCents: 0 },
    ]);
  });
});

describe("fuso horário", () => {
  it("23h30 em São Paulo ainda é o mesmo dia, mesmo já sendo amanhã em UTC", () => {
    const now = new Date("2026-03-11T02:30:00Z");
    expect(todayInTimeZone("America/Sao_Paulo", now)).toBe("2026-03-10");
    expect(todayInTimeZone("UTC", now)).toBe("2026-03-11");
  });
});
