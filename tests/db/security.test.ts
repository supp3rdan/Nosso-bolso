/**
 * Isolamento entre famílias e permissões (RLS + verificações nas funções).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createTestDb, createUser, one, rows, type Db } from "./harness";

let db: Db;
let ana: string, bia: string, intruso: string;
let famA: string, famB: string, debtA: string;

beforeAll(async () => {
  db = await createTestDb();
  ana = await createUser(db, "ana@exemplo.com", "Ana");
  bia = await createUser(db, "bia@exemplo.com", "Bia");
  intruso = await createUser(db, "intruso@exemplo.com", "Intruso");
  famA = await asUser(db, ana, async (tx) => (await one<{ id: string }>(tx, "select create_family('Família A') id")).id);
  famB = await asUser(db, intruso, async (tx) => (await one<{ id: string }>(tx, "select create_family('Família B') id")).id);
  const inv = await asUser(db, ana, (tx) => one<{ token: string }>(tx, "select * from create_invitation($1, 'bia@exemplo.com')", [famA]));
  await asUser(db, bia, (tx) => tx.query("select accept_invitation($1)", [inv.token]));
  debtA = await asUser(db, ana, async (tx) =>
    (
      await one<{ id: string }>(tx, "select create_debt($1::jsonb) id", [
        JSON.stringify({
          family_id: famA, description: "Aluguel", category: "moradia", principal_cents: 200000, charges_cents: 0,
          responsible_user_id: ana, split_method: "equal", installment_count: 1, periodicity: "once",
          participants: [{ user_id: ana, share_cents: 100000 }, { user_id: bia, share_cents: 100000 }],
          installments: [{ number: 1, due_date: "2026-12-10", amount_cents: 200000 }],
        }),
      ])
    ).id,
  );
});

describe("isolamento entre famílias", () => {
  it.each(["families", "family_members", "debts", "debt_participants", "installments", "payments", "audit_log", "debt_balances", "participant_balances"])(
    "quem não é membro não lê %s da outra família",
    async (table) => {
      const col = table === "families" ? "id" : "family_id";
      const r = await asUser(db, intruso, (tx) => rows(tx, `select * from ${table} where ${col} = $1`, [famA]));
      expect(r).toHaveLength(0);
    },
  );

  it("quem não é membro não vê perfis da outra família", async () => {
    const r = await asUser(db, intruso, (tx) => rows(tx, "select * from profiles where id in ($1, $2)", [ana, bia]));
    expect(r).toHaveLength(0);
  });

  it("não cria dívida, pagamento nem convite na família alheia", async () => {
    await expect(
      asUser(db, intruso, (tx) =>
        tx.query("select create_debt($1::jsonb)", [JSON.stringify({ family_id: famA, principal_cents: 100, participants: [], installments: [] })]),
      ),
    ).rejects.toThrow(/sem acesso/);
    await expect(asUser(db, intruso, (tx) => tx.query("select register_payment($1, $2, 100, '2026-12-01')", [debtA, intruso]))).rejects.toThrow(/sem acesso/);
    await expect(asUser(db, intruso, (tx) => tx.query("select * from create_invitation($1, 'x@y.com')", [famA]))).rejects.toThrow(/administradores/);
  });

  it("não coloca pessoa de fora como participante da divisão", async () => {
    await expect(
      asUser(db, ana, (tx) =>
        tx.query("select create_debt($1::jsonb)", [
          JSON.stringify({
            family_id: famA, description: "Teste", principal_cents: 200, responsible_user_id: ana, split_method: "equal",
            installment_count: 1, periodicity: "once",
            participants: [{ user_id: ana, share_cents: 100 }, { user_id: intruso, share_cents: 100 }],
            installments: [{ number: 1, due_date: "2026-12-10", amount_cents: 200 }],
          }),
        ]),
      ),
    ).rejects.toThrow(/membros da família/);
  });
});

describe("escrita direta bloqueada", () => {
  it("membro não insere, altera nem apaga tabelas financeiras diretamente", async () => {
    await expect(asUser(db, ana, (tx) => tx.query("update payments set amount_cents = 1"))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, ana, (tx) => tx.query("delete from debts where id = $1", [debtA]))).rejects.toThrow(/permission denied/);
    await expect(
      asUser(db, ana, (tx) => tx.query("insert into family_members (family_id, user_id, role) values ($1, $2, 'admin')", [famB, ana])),
    ).rejects.toThrow(/permission denied/);
    await expect(asUser(db, ana, (tx) => tx.query("update audit_log set action = 'x'"))).rejects.toThrow(/permission denied/);
  });

  it("nem mesmo o dono do banco apaga registro financeiro", async () => {
    await expect(db.query("delete from debts where id = $1", [debtA])).rejects.toThrow(/não podem ser excluídos/);
  });

  it("membro comum não promove a si mesmo", async () => {
    await expect(asUser(db, bia, (tx) => tx.query("select set_member_role($1, $2, 'admin')", [famA, bia]))).rejects.toThrow(/administradores/);
    await expect(asUser(db, bia, (tx) => tx.query("update family_members set role = 'admin'"))).rejects.toThrow(/permission denied/);
  });

  it("família não fica sem administrador", async () => {
    await expect(asUser(db, ana, (tx) => tx.query("select remove_member($1, $2)", [famA, ana]))).rejects.toThrow(/pelo menos um administrador/);
  });

  it("visitante sem login não lê nem executa nada", async () => {
    await expect(asUser(db, null, (tx) => tx.query("select * from debts"))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, null, (tx) => tx.query("select create_family('x')"))).rejects.toThrow(/permission denied/);
  });

  it("usuário comum não dispara a geração de notificações", async () => {
    await expect(asUser(db, ana, (tx) => tx.query("select generate_due_notifications(null)"))).rejects.toThrow(/permission denied/);
  });

  it("cada um só lê as próprias notificações", async () => {
    await db.query("insert into notifications (user_id, kind, title, body) values ($1, 'payment', 't', 'b')", [bia]);
    const r = await asUser(db, ana, (tx) => rows(tx, "select * from notifications where user_id = $1", [bia]));
    expect(r).toHaveLength(0);
  });
});

describe("LGPD: exclusão de conta", () => {
  it("anonimiza o perfil, mantém o histórico e promove outro administrador", async () => {
    await asUser(db, ana, (tx) => tx.query("select anonymize_my_account()"));
    const p = await one<{ full_name: string; email: string | null }>(db, "select full_name, email from profiles where id = $1", [ana]);
    expect(p).toEqual({ full_name: "Pessoa removida", email: null });
    const admins = await one<{ user_id: string }>(db, "select user_id from family_members where family_id = $1 and role = 'admin'", [famA]);
    expect(admins.user_id).toBe(bia);
    const debt = await asUser(db, bia, (tx) => rows(tx, "select id from debts where id = $1", [debtA]));
    expect(debt).toHaveLength(1);
  });
});
