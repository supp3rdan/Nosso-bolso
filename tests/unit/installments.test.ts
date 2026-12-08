import { describe, expect, it } from "vitest";
import { addMonths } from "@/lib/domain/dates";
import { describeInstallments, generateInstallments, InstallmentError } from "@/lib/domain/installments";

describe("parcelas", () => {
  it("R$ 1.000,00 em 3 parcelas mensais", () => {
    const list = generateInstallments({ totalCents: 100000, count: 3, periodicity: "monthly", firstDueDate: "2026-01-10" });
    expect(list).toEqual([
      { number: 1, dueDate: "2026-01-10", amountCents: 33334 },
      { number: 2, dueDate: "2026-02-10", amountCents: 33333 },
      { number: 3, dueDate: "2026-03-10", amountCents: 33333 },
    ]);
    expect(describeInstallments(100000, list)).toContain("primeira parcela");
  });

  it("dia 31 vira último dia do mês e volta para 31 quando possível", () => {
    const list = generateInstallments({ totalCents: 400, count: 4, periodicity: "monthly", firstDueDate: "2026-01-31" });
    expect(list.map((i) => i.dueDate)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("ano bissexto", () => {
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(generateInstallments({ totalCents: 200, count: 2, periodicity: "yearly", firstDueDate: "2028-02-29" })[1].dueDate).toBe("2029-02-28");
  });

  it("semanal e quinzenal", () => {
    expect(generateInstallments({ totalCents: 300, count: 3, periodicity: "weekly", firstDueDate: "2026-12-28" }).map((i) => i.dueDate))
      .toEqual(["2026-12-28", "2027-01-04", "2027-01-11"]);
    expect(generateInstallments({ totalCents: 200, count: 2, periodicity: "biweekly", firstDueDate: "2026-02-20" })[1].dueDate).toBe("2026-03-06");
  });

  it("soma sempre bate com o total", () => {
    for (const total of [1, 7, 999, 100001, 123456789]) {
      for (const count of [1, 2, 3, 7, 12, 48]) {
        if (count > total) continue;
        const list = generateInstallments({ totalCents: total, count, periodicity: "monthly", firstDueDate: "2026-05-05" });
        expect(list.reduce((s, i) => s + i.amountCents, 0)).toBe(total);
      }
    }
  });

  it("valida entradas", () => {
    expect(() => generateInstallments({ totalCents: 100, count: 0, periodicity: "monthly", firstDueDate: "2026-01-01" })).toThrow(InstallmentError);
    expect(() => generateInstallments({ totalCents: 100, count: 2, periodicity: "once", firstDueDate: "2026-01-01" })).toThrow(InstallmentError);
    expect(() => generateInstallments({ totalCents: 100, count: 2, periodicity: "monthly", firstDueDate: "2026-02-30" })).toThrow(InstallmentError);
  });
});
