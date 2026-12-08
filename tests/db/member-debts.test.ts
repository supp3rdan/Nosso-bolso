/**
 * Dívidas entre membros da família (credor = membro).
 * Família A (admin), B e C: A deve a B, B deve a A, A e B devem a C.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, one, rows, type Db } from "./harness";

let db: Db;
let a: string, b: string, c: string;
let fam: string;

function payload(creditor: string, debtors: string[], description: string, share = 10000) {
  return JSON.stringify({
    family_id: fam, description, category: "outros", principal_cents: share * debtors.length, charges_cents: 0,
    creditor_user_id: creditor, responsible_user_id: creditor, split_method: "equal", installment_count: 1, periodicity: "once",
    participants: debtors.map((user_id) => ({ user_id, share_cents: share })),
    installments: [{ number: 1, due_date: "2026-12-20", amount_cents: share * debtors.length }],
  });
}

async function create(user: string, json: string) {
  return asUser(db, user, async (tx) => (await one<{ id: string }>(tx, "select create_debt($1::jsonb) id", [json])).id);
}

beforeAll(async () => {
  db = await createTestDb();
  a = await createUser(db, "a@exemplo.com", "A");
  b = await createUser(db, "b@exemplo.com", "B");
  c = await createUser(db, "c@exemplo.com", "C");
  fam = await asUser(db, a, async (tx) => (await one<{ id: string }>(tx, "select create_family('Família') id")).id);
  for (const [user, email] of [[b, "b@exemplo.com"], [c, "c@exemplo.com"]]) {
    const inv = await asUser(db, a, (tx) => one<{ token: string }>(tx, "select * from create_invitation($1, $2)", [fam, email]));
    await asUser(db, user, (tx) => tx.query("select accept_invitation($1)", [inv.token]));
  }
});

describe("dívidas entre membros em todos os sentidos", () => {
  it("A deve a B: credor B, só A e B veem", async () => {
    const id = await create(a, payload(b, [a], "A deve B"));
    const d = await one<{ creditor_user_id: string; responsible_user_id: string }>(db, "select * from debts where id = $1", [id]);
    expect(d.creditor_user_id).toBe(b);
    expect(d.responsible_user_id).toBe(b);
    expect(await asUser(db, b, (tx) => rows(tx, "select id from debts where id = $1", [id]))).toHaveLength(1);
    expect(await asUser(db, c, (tx) => rows(tx, "select id from debts where id = $1", [id]))).toHaveLength(0);
  });

  it("B deve a A (registrada por B)", async () => {
    const id = await create(b, payload(a, [b], "B deve A"));
    expect(await asUser(db, a, (tx) => rows(tx, "select id from debts where id = $1", [id]))).toHaveLength(1);
    expect(await asUser(db, c, (tx) => rows(tx, "select id from debts where id = $1", [id]))).toHaveLength(0);
  });

  it("A e B devem a C (registrada por C)", async () => {
    const id = await create(c, payload(c, [a, b], "A e B devem C"));
    for (const u of [a, b, c]) expect(await asUser(db, u, (tx) => rows(tx, "select id from debts where id = $1", [id]))).toHaveLength(1);
    const parts = await rows<{ user_id: string }>(db, "select user_id from debt_participants where debt_id = $1", [id]);
    expect(parts.map((p) => p.user_id).sort()).toEqual([a, b].sort());
  });

  it("devedor paga, credor confirma; o devedor não confirma o próprio pagamento", async () => {
    const id = await create(a, payload(b, [a], "Empréstimo"));
    const pay = await asUser(db, a, (tx) => one<{ id: string }>(tx, "select register_payment($1, $2, 4000, '2026-12-01') id", [id, a]));
    await expect(asUser(db, a, (tx) => tx.query("select review_payment($1, 'confirmed')", [pay.id]))).rejects.toThrow(/quem recebe/);
    await asUser(db, b, (tx) => tx.query("select review_payment($1, 'confirmed')", [pay.id]));
    const bal = await asUser(db, a, (tx) => one<{ paid_cents: string }>(tx, "select paid_cents from debt_balances where debt_id = $1", [id]));
    expect(Number(bal.paid_cents)).toBe(4000);
  });

  it("credor pode cancelar (perdoar) a dívida; o devedor não", async () => {
    const id = await create(a, payload(c, [a], "Perdoável"));
    await expect(asUser(db, a, (tx) => tx.query("select cancel_debt($1, 'quero não pagar')", [id]))).rejects.toThrow(/quem recebe/);
    await asUser(db, c, (tx) => tx.query("select cancel_debt($1, 'dívida perdoada')", [id]));
    const d = await one<{ canceled_at: string | null }>(db, "select canceled_at from debts where id = $1", [id]);
    expect(d.canceled_at).not.toBeNull();
  });
});

describe("regras de consistência", () => {
  it("credor não pode estar entre quem deve", async () => {
    await expect(create(a, payload(a, [a, b], "Errada"))).rejects.toThrow(/não pode estar na divisão/);
  });

  it("credor não registra pagamento em nome próprio", async () => {
    const id = await create(a, payload(b, [a], "Teste pagador"));
    await expect(asUser(db, b, (tx) => tx.query("select register_payment($1, $2, 100, '2026-12-01')", [id, b]))).rejects.toThrow(/para si mesmo/);
  });

  it("credor precisa ser membro da família", async () => {
    const fora = await createUser(db, "fora@exemplo.com", "Fora");
    await expect(create(a, payload(fora, [a], "Fora"))).rejects.toThrow(/membro da família/);
  });

  it("dívidas com credor de fora continuam como antes", async () => {
    const id = await create(a, JSON.stringify({
      family_id: fam, description: "Luz", category: "outros", principal_cents: 20000, charges_cents: 0, creditor: "Companhia",
      responsible_user_id: a, split_method: "equal", installment_count: 1, periodicity: "once",
      participants: [{ user_id: a, share_cents: 10000 }, { user_id: b, share_cents: 10000 }],
      installments: [{ number: 1, due_date: "2026-12-20", amount_cents: 20000 }],
    }));
    const d = await one<{ creditor: string; creditor_user_id: string | null }>(db, "select * from debts where id = $1", [id]);
    expect(d.creditor).toBe("Companhia");
    expect(d.creditor_user_id).toBeNull();
  });

  it("alterar a divisão não coloca o credor como devedor", async () => {
    const id = await create(a, payload(b, [a], "Divisão"));
    // O devedor não altera a divisão; quem recebe altera, mas não pode se incluir.
    await expect(
      asUser(db, a, (tx) => tx.query("select update_debt_split($1, 'equal', $2::jsonb)", [id, JSON.stringify([{ user_id: a, share_cents: 10000 }])])),
    ).rejects.toThrow(/Somente/);
    await expect(
      asUser(db, b, (tx) =>
        tx.query("select update_debt_split($1, 'equal', $2::jsonb)", [id, JSON.stringify([{ user_id: a, share_cents: 5000 }, { user_id: b, share_cents: 5000 }])]),
      ),
    ).rejects.toThrow(/não pode estar na divisão/);
  });
});
