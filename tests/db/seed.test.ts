import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { computeDebtState } from "@/lib/domain/status";
import { asUser, createTestDb, one, rows, SEED_PATH, type Db } from "./harness";

let db: Db;
const ANA = "00000000-0000-4000-a000-00000000a0a1";

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(readFileSync(SEED_PATH, "utf8"));
});

describe("dados fictícios de demonstração", () => {
  it("criam a família de exemplo, claramente identificada", async () => {
    const f = await asUser(db, ANA, (tx) => rows<{ name: string }>(tx, "select name from families"));
    expect(f).toHaveLength(1);
    expect(f[0].name).toMatch(/fictícios/);
    const m = await one<{ n: number }>(db, "select count(*)::int n from family_members");
    expect(m.n).toBe(3);
  });

  it("todas as dívidas fecham ao centavo e têm situações variadas", async () => {
    const debts = await rows<{ id: string; description: string; total: string }>(db, "select id, description, principal_cents + charges_cents as total from debts");
    expect(debts).toHaveLength(4);
    const today = (await one<{ d: string }>(db, "select current_date::text d")).d;
    const statuses = new Set<string>();
    for (const d of debts) {
      expect(d.description).toMatch(/exemplo/);
      const shares = await one<{ s: string }>(db, "select sum(share_cents) s from debt_participants where debt_id = $1", [d.id]);
      const inst = await rows<{ number: number; due_date: string; amount_cents: string }>(db, "select number, due_date::text, amount_cents from installments where debt_id = $1", [d.id]);
      const pays = await rows<{ amount_cents: string; status: "registered" | "confirmed" }>(db, "select amount_cents, status from payments where debt_id = $1", [d.id]);
      expect(Number(shares.s)).toBe(Number(d.total));
      expect(inst.reduce((a, i) => a + Number(i.amount_cents), 0)).toBe(Number(d.total));
      statuses.add(
        computeDebtState({
          totalCents: Number(d.total),
          installments: inst.map((i) => ({ number: i.number, dueDate: i.due_date, amountCents: Number(i.amount_cents) })),
          payments: pays.map((p) => ({ amountCents: Number(p.amount_cents), status: p.status })),
          today,
        }).status,
      );
    }
    expect(statuses.has("paid")).toBe(true);
    expect(statuses.has("overdue")).toBe(true);
  });

  it("rodar de novo não duplica", async () => {
    await db.exec(readFileSync(SEED_PATH, "utf8"));
    expect((await one<{ n: number }>(db, "select count(*)::int n from debts")).n).toBe(4);
  });
});
