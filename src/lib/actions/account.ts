"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "../auth";
import { friendlyError, zodFieldErrors, type ActionState } from "../errors";
import { createAdminClient } from "../supabase/admin";
import { prefsSchema, profileSchema } from "../validation";

export async function updateProfile(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = profileSchema.safeParse({ fullName: form.get("fullName"), timezone: form.get("timezone") });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues) };
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("profiles").update({ full_name: parsed.data.fullName, timezone: parsed.data.timezone }).eq("id", user.id);
  if (error) return { message: friendlyError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: "Perfil salvo." };
}

export async function updatePreferences(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = prefsSchema.safeParse({
    due_soon: form.get("due_soon") === "on",
    overdue: form.get("overdue") === "on",
    invitations: form.get("invitations") === "on",
    payments: form.get("payments") === "on",
    email_enabled: form.get("email_enabled") === "on",
    days_before_due: form.get("days_before_due"),
  });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues) };
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("notification_preferences").upsert({ user_id: user.id, ...parsed.data, updated_at: new Date().toISOString() });
  if (error) return { message: friendlyError(error) };
  return { ok: true, message: "Preferências de aviso salvas." };
}

export async function markAllNotificationsRead() {
  const { supabase, user } = await requireUser();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).is("read_at", null);
  revalidatePath("/notificacoes");
}

/**
 * LGPD: anonimiza os dados pessoais (o histórico financeiro da família é mantido
 * sem identificar a pessoa) e remove o login. Exige digitar EXCLUIR.
 */
export async function deleteAccount(_: ActionState, form: FormData): Promise<ActionState> {
  if (String(form.get("confirm") ?? "").trim().toUpperCase() !== "EXCLUIR") {
    return { fieldErrors: { confirm: "Digite EXCLUIR para confirmar." } };
  }
  const { supabase, user } = await requireUser();
  const { error } = await supabase.rpc("anonymize_my_account");
  if (error) return { message: friendlyError(error) };
  const admin = createAdminClient();
  const del = await admin.auth.admin.deleteUser(user.id);
  if (del.error) {
    console.error("[deleteAccount]", del.error);
    return { message: "Seus dados foram anonimizados, mas não conseguimos remover o login. Tente de novo ou fale com o suporte." };
  }
  await supabase.auth.signOut();
  redirect("/?conta=excluida");
}
