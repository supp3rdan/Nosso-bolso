import { describe, expect, it } from "vitest";
import { buildDebt, toRpcPayload, type DebtDraft } from "@/lib/domain/debt-payload";
import { SplitError } from "@/lib/domain/split";

const base: DebtDraft = {
  familyId: "f",
  description: "Notebook",
  category: "compras",
  principal: 300000,
  charges: 1000,
  creditor: "",
  responsibleUserId: "a",
  participants: ["a", "b"],
  splitMethod: "equal",
  installmentCount: 10,
  periodicity: "monthly",
  firstDueDate: "2027-01-05",
  notes: "",
  shares: {},
  percents: {},
};

describe("montagem da dívida", () => {
  it("inclui juros no total e mostra a fórmula", () => {
    const b = buildDebt(base, { a: "Ana", b: "Bia" });
    expect(b.total).toBe(301000);
    expect(b.formula).toMatch(/juros/);
    expect(b.split.shares.map((s) => s.shareCents)).toEqual([150500, 150500]);
    expect(b.installments).toHaveLength(10);
    const p = toRpcPayload(base, b);
    expect(p.participants.reduce((s, x) => s + x.share_cents, 0)).toBe(301000);
    expect(p.installments.reduce((s, x) => s + x.amount_cents, 0)).toBe(301000);
  });

  it("divisão por valor usa o que foi digitado", () => {
    const b = buildDebt({ ...base, charges: 0, splitMethod: "amount", shares: { a: "2.000,00", b: "1.000" } });
    expect(b.split.shares.map((s) => s.shareCents)).toEqual([200000, 100000]);
  });

  it("percentual faltando gera mensagem com o nome", () => {
    expect(() => buildDebt({ ...base, splitMethod: "percent", percents: { a: "50" } }, { a: "Ana", b: "Bia" })).toThrow(SplitError);
    expect(() => buildDebt({ ...base, splitMethod: "percent", percents: { a: "50" } }, { a: "Ana", b: "Bia" })).toThrow(/Bia/);
  });

  it("pagamento único ignora o número de parcelas", () => {
    expect(buildDebt({ ...base, periodicity: "once", installmentCount: 5 }).installments).toHaveLength(1);
  });
});

describe("toRpcPayload com credor membro", () => {
  it("envia creditor_user_id e usa quem recebe como responsável", () => {
    const draft = {
      familyId: "f", description: "Empréstimo", category: "outros", principal: 10000, charges: 0, creditor: "ignorado",
      creditorUserId: "b", responsibleUserId: "a", participants: ["a"], splitMethod: "equal" as const, installmentCount: 1,
      periodicity: "once" as const, firstDueDate: "2026-12-20", notes: "", shares: {}, percents: {},
    };
    const p = toRpcPayload(draft, buildDebt(draft));
    expect(p.creditor_user_id).toBe("b");
    expect(p.responsible_user_id).toBe("b");
    expect(p.creditor).toBeNull();
  });
});
