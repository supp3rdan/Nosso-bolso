import { describe, expect, it } from "vitest";
import { memberLedger, type LedgerDebt } from "@/lib/domain/ledger";

const debt = (creditorUserId: string | null, owed: Record<string, number>, canceled = false): LedgerDebt => ({
  creditorUserId,
  canceled,
  balances: Object.entries(owed).map(([userId, owedCents]) => ({ userId, owedCents })),
});

describe("memberLedger (você deve / te devem)", () => {
  it("separa o que eu devo do que me devem e faz o saldo por pessoa", () => {
    const r = memberLedger(
      [
        debt("b", { a: 5000 }), // a deve 50 a b
        debt("a", { b: 2000 }), // b deve 20 a a
        debt("c", { a: 3000, b: 3000 }), // a e b devem 30 cada a c
      ],
      "a",
    );
    expect(r.iOweCents).toBe(8000);
    expect(r.owedToMeCents).toBe(2000);
    const byB = r.byPerson.find((l) => l.userId === "b")!;
    expect(byB).toMatchObject({ iOweCents: 5000, owesMeCents: 2000, netCents: -3000 });
    expect(r.byPerson.find((l) => l.userId === "c")!.netCents).toBe(-3000);
  });

  it("ignora dívidas com credor de fora, canceladas e o que já foi pago", () => {
    const r = memberLedger([debt(null, { a: 9000 }), debt("b", { a: 9000 }, true), debt("b", { a: 0 })], "a");
    expect(r).toEqual({ iOweCents: 0, owedToMeCents: 0, byPerson: [] });
  });

  it("não mostra dívidas entre outras pessoas", () => {
    const r = memberLedger([debt("b", { c: 1000 })], "a");
    expect(r.byPerson).toEqual([]);
  });
});
