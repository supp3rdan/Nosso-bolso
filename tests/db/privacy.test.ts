/**
 * Privacidade das dívidas dentro da família: só quem está envolvido
 * (responsável ou na divisão) vê a dívida. Família com A (admin), B e C:
 * a dívida entre A e B fica invisível para C, e a entre B e C, para A
 * (mesmo sendo administrador).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, one, rows, type Db } from "./harness";

let db: Db;
let a: string, b: string, c: string;
let fam: string, debtAB: string, debtBC: string;

function debtPayload(responsible: string, people: string[], description: string) {
  const share = 10000;
  return JSON.stringify({
    family_id: fam, description, category: "outros", principal_cents: share * people.length, charges_cents: 0,
    responsible_user_id: responsible, split_method: "equal", installment_count: 1, periodicity: "once",
    participants: people.map((user_id) => ({ user_id, share_cents: share })),
    installments: [{ number: 1, due_date: "2026-12-20", amount_cents: share * people.length }],
  });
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
  // A deve a B: B é responsável (pagou), A está na divisão.
  debtAB = await asUser(db, a, async (tx) => (await one<{ id: string }>(tx, "select create_debt($1::jsonb) id", [debtPayload(b, [a], "A deve B")])).id);
  await asUser(db, a, (tx) => tx.query("select register_payment($1, $2, 1000, '2026-12-01')", [debtAB, a]));
  debtBC = await asUser(db, b, async (tx) => (await one<{ id: string }>(tx, "select create_debt($1::jsonb) id", [debtPayload(b, [b, c], "B e C")])).id);
});

const TABLES: [string, string][] = [
  ["debts", "id"],
  ["debt_participants", "debt_id"],
  ["installments", "debt_id"],
  ["payments", "debt_id"],
  ["debt_balances", "debt_id"],
  ["participant_balances", "debt_id"],
];

describe("dívida visível só para os envolvidos", () => {
  it.each(TABLES)("A e B leem %s da dívida entre eles", async (table, col) => {
    for (const user of [a, b]) {
      const r = await asUser(db, user, (tx) => rows(tx, `select * from ${table} where ${col} = $1`, [debtAB]));
      expect(r.length).toBeGreaterThan(0);
    }
  });

  it.each(TABLES)("C não lê %s da dívida entre A e B", async (table, col) => {
    const r = await asUser(db, c, (tx) => rows(tx, `select * from ${table} where ${col} = $1`, [debtAB]));
    expect(r).toHaveLength(0);
  });

  it("administrador não envolvido também não vê", async () => {
    const r = await asUser(db, a, (tx) => rows(tx, "select * from debts where id = $1", [debtBC]));
    expect(r).toHaveLength(0);
  });

  it("C vê só as próprias dívidas na lista da família", async () => {
    const r = await asUser(db, c, (tx) => rows<{ id: string }>(tx, "select id from debts where family_id = $1", [fam]));
    expect(r.map((x) => x.id)).toEqual([debtBC]);
  });

  it("histórico (auditoria) da dívida não aparece para quem não está envolvido", async () => {
    const q = `select * from audit_log where family_id = $1
               and (entity_id = $2 or new_data ->> 'debt_id' = $2 or old_data ->> 'debt_id' = $2)`;
    expect(await asUser(db, c, (tx) => rows(tx, q, [fam, debtAB]))).toHaveLength(0);
    expect((await asUser(db, b, (tx) => rows(tx, q, [fam, debtAB]))).length).toBeGreaterThan(0);
    // Eventos da família (ex.: entrada de membros) continuam visíveis para todos.
    expect((await asUser(db, c, (tx) => rows(tx, "select * from audit_log where entity = 'family_members'"))).length).toBeGreaterThan(0);
  });
});

describe("operações respeitam a privacidade", () => {
  it("C não registra pagamento, não edita nem cancela a dívida de A e B", async () => {
    await expect(asUser(db, c, (tx) => tx.query("select register_payment($1, $2, 100, '2026-12-01')", [debtAB, c]))).rejects.toThrow(/sem acesso/);
    await expect(asUser(db, c, (tx) => tx.query("select update_debt_details($1, 'x', 'outros', null, null)", [debtAB]))).rejects.toThrow(/sem acesso/);
    await expect(asUser(db, a, (tx) => tx.query("select cancel_debt($1, 'motivo')", [debtBC]))).rejects.toThrow(/sem acesso/);
  });

  it("não registra pagamento em nome de quem não está envolvido", async () => {
    await expect(asUser(db, b, (tx) => tx.query("select register_payment($1, $2, 100, '2026-12-01')", [debtAB, c]))).rejects.toThrow(/envolvido/);
  });

  it("não lança dívida em que não esteja envolvido", async () => {
    await expect(asUser(db, c, (tx) => tx.query("select create_debt($1::jsonb)", [debtPayload(a, [b], "Alheia")]))).rejects.toThrow(/envolvido/);
  });

  it("quem é só responsável (fora da divisão) pode lançar", async () => {
    const r = await asUser(db, c, (tx) => one<{ id: string }>(tx, "select create_debt($1::jsonb) id", [debtPayload(c, [a], "C pagou por A")]));
    expect(r.id).toBeTruthy();
  });
});
