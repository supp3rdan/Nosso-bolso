"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFamily, UUID_RE } from "../auth";
import { loadMembers } from "../data/family";
import { CATEGORIES } from "../domain/categories";
import { buildDebt, toRpcPayload, type DebtDraft } from "../domain/debt-payload";
import { InstallmentError } from "../domain/installments";
import { computeSplit, SplitError, type SplitMethod } from "../domain/split";
import { parseBRL, parsePercentToBp } from "../domain/money";
import { friendlyError, zodFieldErrors, type ActionState } from "../errors";
import { suggestCategory, type CategorySuggestion } from "../insights/categorize";
import { findPossibleDuplicates } from "../insights/duplicates";
import { safeInsight } from "../insights/suggestions";
import { debtFormSchema } from "../validation";

function perPerson(form: FormData, prefix: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = String(v);
  return out;
}

export async function createDebt(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = debtFormSchema.safeParse({
    familyId: form.get("familyId"),
    description: form.get("description"),
    category: form.get("category"),
    principal: form.get("principal") ?? "",
    charges: form.get("charges") ?? "",
    creditor: form.get("creditor") ?? "",
    creditorUserId: form.get("creditorType") === "member" ? form.get("creditorUserId") ?? "" : "",
    responsibleUserId: form.get("responsibleUserId"),
    participants: form.getAll("participants").map(String),
    splitMethod: form.get("splitMethod"),
    installmentCount: form.get("installmentCount") || 1,
    periodicity: form.get("periodicity"),
    firstDueDate: form.get("firstDueDate"),
    notes: form.get("notes") ?? "",
    shares: perPerson(form, "share_"),
    percents: perPerson(form, "percent_"),
    confirmDuplicate: form.get("confirmDuplicate") === "1",
  });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues), message: "Confira os campos destacados." };
  const input = parsed.data;
  if (input.creditorUserId) {
    input.responsibleUserId = input.creditorUserId;
    if (input.participants.includes(input.creditorUserId)) {
      return {
        fieldErrors: { participants: "Quem recebe não pode estar entre quem deve. Desmarque essa pessoa na divisão." },
        message: "Confira os campos destacados.",
      };
    }
  }

  const { supabase, family, user } = await requireFamily(input.familyId);
  // Privacidade: a dívida só é visível para os envolvidos (o banco também confere).
  if (input.responsibleUserId !== user.id && !input.participants.includes(user.id)) {
    return {
      fieldErrors: {
        participants: input.creditorUserId
          ? "Inclua você entre quem deve ou como quem recebe: só as pessoas envolvidas veem a dívida."
          : "Inclua você na divisão ou como quem faz o pagamento: só as pessoas envolvidas veem a dívida.",
      },
      message: "Confira os campos destacados.",
    };
  }
  const members = await loadMembers(supabase, family.id);
  const names = Object.fromEntries(members.map((m) => [m.userId, m.name]));
  if (!input.participants.every((id) => id in names) || !(input.responsibleUserId in names)) {
    return { message: "Alguém escolhido não faz mais parte da família. Recarregue a página." };
  }

  const draft: DebtDraft = {
    ...input,
    principal: input.principal,
    charges: input.charges,
    periodicity: input.periodicity,
  };

  // Recalcula no servidor: a prévia do navegador é só conveniência.
  let built;
  try {
    built = buildDebt(draft, names);
  } catch (e) {
    if (e instanceof SplitError) return { fieldErrors: { split: e.message }, message: e.message };
    if (e instanceof InstallmentError) return { fieldErrors: { installmentCount: e.message }, message: e.message };
    throw e;
  }

  if (!input.confirmDuplicate && family.insights_enabled) {
    const { data: recent } = await supabase
      .from("debts")
      .select("id, description, principal_cents, charges_cents, first_due_date, created_at")
      .eq("family_id", family.id)
      .is("canceled_at", null)
      .order("created_at", { ascending: false })
      .limit(100);
    const dups = safeInsight(
      () =>
        findPossibleDuplicates(
          { description: input.description, totalCents: built.total, date: input.firstDueDate },
          (recent ?? []).map((d) => ({
            id: d.id,
            description: d.description,
            totalCents: Number(d.principal_cents) + Number(d.charges_cents),
            date: d.first_due_date,
          })),
        ),
      [],
    );
    if (dups.length > 0) {
      return {
        duplicates: dups,
        message: "Parece que esta dívida já foi registrada. Confira antes de salvar.",
      };
    }
  }

  const { data, error } = await supabase.rpc("create_debt", { p_debt: toRpcPayload(draft, built) });
  if (error) return { message: friendlyError(error) };
  revalidatePath(`/f/${family.id}`, "layout");
  redirect(`/f/${family.id}/dividas/${data}?criada=1`);
}

/** Sugestão de categoria para a descrição digitada (opcional; nunca bloqueia o formulário). */
export async function suggestCategoryAction(familyId: string, description: string): Promise<CategorySuggestion | null> {
  if (!UUID_RE.test(familyId) || description.trim().length < 3 || description.length > 140) return null;
  const { supabase, family } = await requireFamily(familyId);
  if (!family.insights_enabled) return null;
  const { data } = await supabase
    .from("debts")
    .select("description, category")
    .eq("family_id", familyId)
    .order("created_at", { ascending: false })
    .limit(300);
  return safeInsight(() => suggestCategory(description, data ?? []), null);
}

export async function updateDebtDetails(_: ActionState, form: FormData): Promise<ActionState> {
  const familyId = String(form.get("familyId"));
  const debtId = String(form.get("debtId"));
  const { supabase } = await requireFamily(familyId);
  const description = String(form.get("description") ?? "").trim();
  const category = String(form.get("category") ?? "outros");
  if (!description) return { fieldErrors: { description: "Descreva a dívida." } };
  if (!(category in CATEGORIES)) return { fieldErrors: { category: "Escolha uma categoria." } };
  const { error } = await supabase.rpc("update_debt_details", {
    p_debt_id: debtId,
    p_description: description.slice(0, 140),
    p_category: category,
    p_creditor: String(form.get("creditor") ?? "").slice(0, 120),
    p_notes: String(form.get("notes") ?? "").slice(0, 2000),
  });
  if (error) return { message: friendlyError(error) };
  revalidatePath(`/f/${familyId}/dividas/${debtId}`);
  return { ok: true, message: "Alterações salvas e registradas no histórico." };
}

export async function updateDebtSplit(_: ActionState, form: FormData): Promise<ActionState> {
  const familyId = String(form.get("familyId"));
  const debtId = String(form.get("debtId"));
  const method = String(form.get("splitMethod")) as SplitMethod;
  const totalCents = Number(form.get("totalCents"));
  const ids = form.getAll("participants").map(String);
  const { supabase } = await requireFamily(familyId);
  const members = await loadMembers(supabase, familyId);
  const names = Object.fromEntries(members.map((m) => [m.userId, m.name]));
  const shares = perPerson(form, "share_");
  const percents = perPerson(form, "percent_");
  let result;
  try {
    result = computeSplit(
      totalCents,
      method,
      ids.map((userId) => ({
        userId,
        name: names[userId],
        amountCents: method === "amount" ? (parseBRL(shares[userId] ?? "") ?? -1) : undefined,
        percentBp: method === "percent" ? (parsePercentToBp(percents[userId] ?? "") ?? -1) : undefined,
      })),
    );
  } catch (e) {
    if (e instanceof SplitError) return { message: e.message };
    throw e;
  }
  // O total vem do formulário só para a prévia; o banco confere contra o total real da dívida.
  const { error } = await supabase.rpc("update_debt_split", {
    p_debt_id: debtId,
    p_split_method: method,
    p_participants: result.shares.map((s) => ({ user_id: s.userId, share_cents: s.shareCents, percent_bp: s.percentBp })),
  });
  if (error) return { message: friendlyError(error) };
  revalidatePath(`/f/${familyId}/dividas/${debtId}`);
  return { ok: true, message: "Divisão atualizada. A alteração ficou registrada no histórico." };
}

export async function cancelDebt(_: ActionState, form: FormData): Promise<ActionState> {
  const familyId = String(form.get("familyId"));
  const debtId = String(form.get("debtId"));
  const { supabase } = await requireFamily(familyId);
  const { error } = await supabase.rpc("cancel_debt", { p_debt_id: debtId, p_reason: String(form.get("reason") ?? "") });
  if (error) return { message: friendlyError(error) };
  revalidatePath(`/f/${familyId}`, "layout");
  return { ok: true, message: "Dívida cancelada. Ela continua no histórico." };
}

const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf"]);

export async function uploadAttachment(_: ActionState, form: FormData): Promise<ActionState> {
  const familyId = String(form.get("familyId"));
  const debtId = String(form.get("debtId"));
  const file = form.get("file");
  const { supabase, user } = await requireFamily(familyId);
  if (!UUID_RE.test(debtId)) return { message: "Dívida inválida." };
  if (!(file instanceof File) || file.size === 0) return { message: "Escolha um arquivo." };
  if (file.size > 10 * 1024 * 1024) return { message: "O arquivo passa de 10 MB." };
  if (!ALLOWED_TYPES.has(file.type)) return { message: "Envie uma imagem (PNG, JPG, WEBP) ou PDF." };
  const safeName = file.name.normalize("NFD").replace(/[^\w.-]+/g, "_").slice(-80);
  const path = `${familyId}/${debtId}/${crypto.randomUUID()}-${safeName}`;
  const up = await supabase.storage.from("debt-attachments").upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) return { message: "Não foi possível enviar o arquivo. Tente de novo." };
  const { error } = await supabase
    .from("debt_attachments")
    .insert({ debt_id: debtId, family_id: familyId, storage_path: path, file_name: file.name.slice(0, 200), uploaded_by: user.id });
  if (error) return { message: friendlyError(error) };
  revalidatePath(`/f/${familyId}/dividas/${debtId}`);
  return { ok: true, message: "Anexo enviado." };
}
