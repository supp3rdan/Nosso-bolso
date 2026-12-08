/**
 * Fluxo completo no banco real (migrações do Supabase em PGlite):
 * cadastro → família → convite → aceite → dívida dividida e parcelada →
 * pagamento parcial → saldos → confirmação/contestação/estorno → notificações.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { generateInstallments } from "@/lib/domain/installments";
import { computeSplit } from "@/lib/domain/split";
import { asService, asUser, createTestDb, createUser, one, rows, type Db } from "./harness";

let db: Db;
let ana: string, bia: string, caio: string;
let familyId: string;
let debtId: string;
let paymentId: string;

function debtPayload(family: string, responsible: string, members: string[], totalCents = 30000) {
  const split = computeSplit(totalCents, "equal", members.map((userId) => ({ userId })));
  const installments = generateInstallments({ totalCents, count: 3, periodicity: "monthly", firstDueDate: "2026-01-10" });
  return {
    family_id: family,
    description: "Conserto da geladeira",
    category: "moradia",
    principal_cents: totalCents,
    charges_cents: 0,
    creditor: "Assistência Técnica Exemplo",
    responsible_user_id: responsible,
    split_method: "equal",
    installment_count: 3,
    periodicity: "monthly",
    notes: null,
    participants: split.shares.map((s) => ({ user_id: s.userId, share_cents: s.shareCents, percent_bp: s.percentBp })),
    installments: installments.map((i) => ({ number: i.number, due_date: i.dueDate, amount_cents: i.amountCents })),
  };
}

beforeAll(async () => {
  db = await createTestDb();
  ana = await createUser(db, "ana@exemplo.com", "Ana Exemplo");
  bia = await createUser(db, "bia@exemplo.com", "Bia Exemplo");
  caio = await createUser(db, "caio@exemplo.com", "Caio Exemplo");
});

describe("fluxo completo", () => {
  it("cadastro cria perfil e preferências", async () => {
    const p = await asUser(db, ana, (tx) => one<{ full_name: string; email: string }>(tx, "select full_name, email from profiles where id = $1", [ana]));
    expect(p).toEqual({ full_name: "Ana Exemplo", email: "ana@exemplo.com" });
    const prefs = await asUser(db, ana, (tx) => rows(tx, "select * from notification_preferences"));
    expect(prefs).toHaveLength(1);
  });

  it("cria família e vira administradora", async () => {
    familyId = await asUser(db, ana, async (tx) => (await one<{ id: string }>(tx, "select create_family('Família Exemplo') as id")).id);
    const m = await asUser(db, ana, (tx) => rows<{ role: string }>(tx, "select role from family_members where family_id = $1", [familyId]));
    expect(m).toEqual([{ role: "admin" }]);
  });

  it("convida por e-mail; o convidado vê a notificação e aceita", async () => {
    const inv = await asUser(db, ana, (tx) => one<{ token: string }>(tx, "select * from create_invitation($1, 'bia@exemplo.com', 'member')", [familyId]));
    expect(inv.token).toMatch(/^[0-9a-f]{64}$/);

    // O token nunca é armazenado em texto puro
    const stored = await one<{ n: number }>(db, "select count(*)::int as n from family_invitations where token_hash = $1", [inv.token]);
    expect(stored.n).toBe(0);

    const notes = await asUser(db, bia, (tx) => rows<{ kind: string }>(tx, "select kind from notifications"));
    expect(notes.map((n) => n.kind)).toContain("invitation");

    // Caio não pode usar um convite endereçado à Bia
    await expect(asUser(db, caio, (tx) => tx.query("select accept_invitation($1)", [inv.token]))).rejects.toThrow(/outro e-mail/);

    const preview = await asUser(db, bia, (tx) => one<{ family_name: string }>(tx, "select * from get_invitation($1)", [inv.token]));
    expect(preview.family_name).toBe("Família Exemplo");
    await asUser(db, bia, (tx) => tx.query("select accept_invitation($1)", [inv.token]));
    await expect(asUser(db, bia, (tx) => tx.query("select accept_invitation($1)", [inv.token]))).rejects.toThrow(/já foi usado/);
  });

  it("convidado por e-mail pode aceitar pela lista de convites; outra pessoa não", async () => {
    const dani = await createUser(db, "dani@exemplo.com", "Dani Exemplo");
    const inv = await asUser(db, ana, (tx) => one<{ invitation_id: string }>(tx, "select * from create_invitation($1, 'dani@exemplo.com', 'member')", [familyId]));
    await expect(asUser(db, caio, (tx) => tx.query("select respond_invitation_by_id($1, true)", [inv.invitation_id]))).rejects.toThrow(/não encontrado/);
    const seen = await asUser(db, dani, (tx) => rows(tx, "select id from family_invitations where status = 'pending'"));
    expect(seen).toHaveLength(1);
    await asUser(db, dani, (tx) => tx.query("select respond_invitation_by_id($1, false)", [inv.invitation_id]));
    const st = await one<{ status: string }>(db, "select status from family_invitations where id = $1", [inv.invitation_id]);
    expect(st.status).toBe("declined");
  });

  it("convite por link pode ser recusado", async () => {
    const inv = await asUser(db, ana, (tx) => one<{ token: string }>(tx, "select * from create_invitation($1, null, 'member')", [familyId]));
    await asUser(db, caio, (tx) => tx.query("select decline_invitation($1)", [inv.token]));
    const inv2 = await asUser(db, ana, (tx) => one<{ token: string }>(tx, "select * from create_invitation($1, null, 'member')", [familyId]));
    await asUser(db, caio, (tx) => tx.query("select accept_invitation($1)", [inv2.token]));
    const n = await asUser(db, caio, (tx) => one<{ n: number }>(tx, "select count(*)::int n from family_members where family_id = $1", [familyId]));
    expect(n.n).toBe(3);
  });

  it("registra dívida dividida entre 3 com 3 parcelas", async () => {
    debtId = await asUser(db, bia, async (tx) =>
      (await one<{ id: string }>(tx, "select create_debt($1::jsonb) as id", [JSON.stringify(debtPayload(familyId, ana, [ana, bia, caio]))])).id,
    );
    const shares = await asUser(db, caio, (tx) =>
      rows<{ share_cents: string }>(tx, "select share_cents from debt_participants where debt_id = $1 order by share_cents desc", [debtId]),
    );
    expect(shares.map((s) => Number(s.share_cents))).toEqual([10000, 10000, 10000]);
    const inst = await asUser(db, caio, (tx) => rows(tx, "select number, due_date from installments where debt_id = $1 order by number", [debtId]));
    expect(inst).toHaveLength(3);
  });

  it("rejeita divisão que não fecha o total", async () => {
    const bad = debtPayload(familyId, ana, [ana, bia]);
    bad.participants[0].share_cents -= 1;
    await expect(asUser(db, ana, (tx) => tx.query("select create_debt($1::jsonb)", [JSON.stringify(bad)]))).rejects.toThrow(/não bate com o total/);
  });

  it("rejeita parcelas que não fecham o total", async () => {
    const bad = debtPayload(familyId, ana, [ana, bia]);
    bad.installments[2].amount_cents += 5;
    await expect(asUser(db, ana, (tx) => tx.query("select create_debt($1::jsonb)", [JSON.stringify(bad)]))).rejects.toThrow(/parcelas/);
  });

  it("pagamento parcial atualiza saldos e notifica os outros", async () => {
    const inst1 = await asUser(db, caio, (tx) => one<{ id: string }>(tx, "select id from installments where debt_id = $1 and number = 1", [debtId]));
    paymentId = await asUser(db, caio, async (tx) =>
      (await one<{ id: string }>(tx, "select register_payment($1, $2, 10000, '2026-01-09', $3, 'Pix') as id", [debtId, caio, inst1.id])).id,
    );
    const bal = await asUser(db, ana, (tx) => one<{ paid_cents: string; amount_cents: string }>(tx, "select * from debt_balances where debt_id = $1", [debtId]));
    expect(Number(bal.paid_cents)).toBe(10000);
    expect(Number(bal.amount_cents)).toBe(30000);
    const pb = await asUser(db, ana, (tx) =>
      one<{ paid_cents: string }>(tx, "select paid_cents from participant_balances where debt_id = $1 and user_id = $2", [debtId, caio]),
    );
    expect(Number(pb.paid_cents)).toBe(10000);
    const notes = await asUser(db, ana, (tx) => rows<{ kind: string }>(tx, "select kind from notifications where kind = 'payment'"));
    expect(notes).toHaveLength(1);
  });

  it("não permite pagar mais que o saldo restante", async () => {
    await expect(
      asUser(db, bia, (tx) => tx.query("select register_payment($1, $2, 20001, '2026-01-09')", [debtId, bia])),
    ).rejects.toThrow(/maior que o saldo restante/);
  });

  it("quem pagou não confirma o próprio pagamento; a responsável confirma", async () => {
    await expect(asUser(db, caio, (tx) => tx.query("select review_payment($1, 'confirmed')", [paymentId]))).rejects.toThrow(/confirmação/);
    await asUser(db, ana, (tx) => tx.query("select review_payment($1, 'confirmed')", [paymentId]));
    const p = await one<{ status: string }>(db, "select status from payments where id = $1", [paymentId]);
    expect(p.status).toBe("confirmed");
  });

  it("contestação tira o valor do saldo; só administrador estorna", async () => {
    const pid = await asUser(db, bia, async (tx) => (await one<{ id: string }>(tx, "select register_payment($1, $2, 5000, '2026-01-12') as id", [debtId, bia])).id);
    await asUser(db, caio, (tx) => tx.query("select review_payment($1, 'disputed', 'Não vi o comprovante')", [pid]));
    let bal = await one<{ paid_cents: string; disputed_cents: string }>(db, "select * from debt_balances where debt_id = $1", [debtId]);
    expect(Number(bal.paid_cents)).toBe(10000);
    expect(Number(bal.disputed_cents)).toBe(5000);

    await expect(asUser(db, bia, (tx) => tx.query("select review_payment($1, 'reversed', 'Lancei errado')", [pid]))).rejects.toThrow(/administradores/);
    await asUser(db, ana, (tx) => tx.query("select review_payment($1, 'reversed', 'Lançado em duplicidade')", [pid]));
    bal = await one(db, "select * from debt_balances where debt_id = $1", [debtId]);
    expect(Number(bal.paid_cents)).toBe(10000);
  });

  it("gera notificações de vencimento e atraso uma única vez", async () => {
    const n1 = await asService(db, async (tx) => (await one<{ n: number }>(tx, "select generate_due_notifications('2026-02-12') as n")).n);
    expect(n1).toBeGreaterThan(0);
    await asService(db, (tx) => tx.query("select generate_due_notifications('2026-02-12')"));
    const overdue = await asUser(db, bia, (tx) => rows<{ dedupe_key: string }>(tx, "select dedupe_key from notifications where kind = 'overdue'"));
    expect(overdue).toHaveLength(1); // parcela 2 (venceu em 10/02); parcela 1 já foi paga
    expect(overdue[0].dedupe_key).toMatch(/^overdue:/);
  });

  it("trilha de auditoria registra a dívida e os pagamentos", async () => {
    const audit = await asUser(db, caio, (tx) =>
      rows<{ entity: string; action: string }>(tx, "select entity, action from audit_log where family_id = $1", [familyId]),
    );
    const kinds = new Set(audit.map((a) => `${a.entity}:${a.action}`));
    expect(kinds.has("debts:insert")).toBe(true);
    expect(kinds.has("payments:insert")).toBe(true);
    expect(kinds.has("payments:update")).toBe(true);
    expect(JSON.stringify(audit)).not.toContain("token_hash");
  });

  it("editar a divisão fica no histórico", async () => {
    const split = computeSplit(30000, "percent", [
      { userId: ana, percentBp: 5000 },
      { userId: bia, percentBp: 5000 },
    ]);
    await asUser(db, bia, (tx) =>
      tx.query("select update_debt_split($1, 'percent', $2::jsonb)", [
        debtId,
        JSON.stringify(split.shares.map((s) => ({ user_id: s.userId, share_cents: s.shareCents, percent_bp: s.percentBp }))),
      ]),
    );
    const caioShare = await one<{ share_cents: string }>(db, "select share_cents from debt_participants where debt_id = $1 and user_id = $2", [debtId, caio]);
    expect(Number(caioShare.share_cents)).toBe(0);
    const changes = await one<{ n: number }>(db, "select count(*)::int n from audit_log where entity = 'debt_participants' and action = 'update'");
    expect(changes.n).toBeGreaterThanOrEqual(3);
  });

  it("cancelamento é lógico e exige motivo", async () => {
    await expect(asUser(db, ana, (tx) => tx.query("select cancel_debt($1, '')", [debtId]))).rejects.toThrow(/motivo/);
    await asUser(db, ana, (tx) => tx.query("select cancel_debt($1, 'Garantia cobriu o conserto')", [debtId]));
    const d = await one<{ canceled_at: string | null }>(db, "select canceled_at from debts where id = $1", [debtId]);
    expect(d.canceled_at).not.toBeNull();
    await expect(asUser(db, bia, (tx) => tx.query("select register_payment($1, $2, 100, '2026-01-12')", [debtId, bia]))).rejects.toThrow(/cancelada/);
  });
});
