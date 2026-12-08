"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFamily, requireUser, UUID_RE } from "../auth";
import { sendEmail } from "../email";
import { requestSiteUrl } from "../env";
import { friendlyError, zodFieldErrors, type ActionState } from "../errors";
import { familySchema, inviteSchema } from "../validation";

export async function createFamily(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = familySchema.safeParse({ name: form.get("name") });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues), data: { name: String(form.get("name") ?? "") } };
  const { supabase, profile } = await requireUser();
  const { data, error } = await supabase.rpc("create_family", { p_name: parsed.data.name, p_timezone: profile.timezone });
  if (error) return { message: friendlyError(error) };
  redirect(`/f/${data}?nova=1`);
}

export async function createInvite(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = inviteSchema.safeParse({ familyId: form.get("familyId"), email: form.get("email") ?? "", role: form.get("role") ?? "member" });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues) };
  const { supabase, family, profile } = await requireFamily(parsed.data.familyId);
  const email = parsed.data.email || null;
  const { data, error } = await supabase
    .rpc("create_invitation", { p_family_id: family.id, p_email: email, p_role: parsed.data.role })
    .single<{ invitation_id: string; token: string }>();
  if (error || !data) return { message: friendlyError(error) };
  const link = `${await requestSiteUrl()}/convite/${data.token}`;
  let emailed = false;
  if (email) {
    emailed = await sendEmail(
      email,
      `${profile.full_name} convidou você para a família ${family.name}`,
      `Olá!\n\n${profile.full_name} convidou você para organizar as finanças da família "${family.name}".\n\nPara aceitar, abra o link (válido por 7 dias):\n${link}\n\nSe você não esperava este convite, pode ignorar este e-mail.`,
    );
  }
  revalidatePath(`/f/${family.id}/membros`);
  return {
    ok: true,
    message: email
      ? emailed
        ? `Convite enviado para ${email}. Você também pode copiar o link abaixo.`
        : `Convite criado para ${email}. Envie o link abaixo para a pessoa (por WhatsApp, por exemplo).`
      : "Link de convite criado. Qualquer pessoa com este link pode entrar na família durante 7 dias.",
    data: { link },
  };
}

export async function revokeInvite(form: FormData) {
  const familyId = String(form.get("familyId"));
  const { supabase } = await requireFamily(familyId);
  await supabase.rpc("revoke_invitation", { p_invitation_id: String(form.get("invitationId")) });
  revalidatePath(`/f/${familyId}/membros`);
}

export async function respondInvite(_: ActionState, form: FormData): Promise<ActionState> {
  const token = String(form.get("token") ?? "");
  const accept = form.get("decision") === "accept";
  const { supabase } = await requireUser();
  if (!/^[0-9a-f]{64}$/.test(token)) return { message: "Link de convite inválido." };
  if (accept) {
    const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });
    if (error) return { message: friendlyError(error) };
    redirect(`/f/${data}?bemvindo=1`);
  }
  const { error } = await supabase.rpc("decline_invitation", { p_token: token });
  if (error) return { message: friendlyError(error) };
  redirect("/familias?convite=recusado");
}

export async function respondInviteById(form: FormData) {
  const id = String(form.get("invitationId") ?? "");
  const accept = form.get("decision") === "accept";
  const { supabase } = await requireUser();
  if (!UUID_RE.test(id)) return;
  const { data, error } = await supabase.rpc("respond_invitation_by_id", { p_invitation_id: id, p_accept: accept });
  if (error) redirect(`/familias?erro=${encodeURIComponent(friendlyError(error))}`);
  redirect(accept ? `/f/${data}?bemvindo=1` : "/familias?convite=recusado");
}

export async function setMemberRole(form: FormData) {
  const familyId = String(form.get("familyId"));
  const { supabase } = await requireFamily(familyId);
  const { error } = await supabase.rpc("set_member_role", {
    p_family_id: familyId,
    p_user_id: String(form.get("userId")),
    p_role: form.get("role") === "admin" ? "admin" : "member",
  });
  if (error) redirect(`/f/${familyId}/membros?erro=${encodeURIComponent(friendlyError(error))}`);
  revalidatePath(`/f/${familyId}/membros`);
}

export async function removeMember(form: FormData) {
  const familyId = String(form.get("familyId"));
  const userId = String(form.get("userId"));
  const { supabase, user } = await requireFamily(familyId);
  if (!UUID_RE.test(userId)) return;
  const { error } = await supabase.rpc("remove_member", { p_family_id: familyId, p_user_id: userId });
  if (error) redirect(`/f/${familyId}/membros?erro=${encodeURIComponent(friendlyError(error))}`);
  if (userId === user.id) redirect("/familias");
  revalidatePath(`/f/${familyId}/membros`);
}

export async function updateFamilySettings(_: ActionState, form: FormData): Promise<ActionState> {
  const familyId = String(form.get("familyId"));
  const parsed = familySchema.safeParse({ name: form.get("name") });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues) };
  const { supabase, isAdmin } = await requireFamily(familyId);
  if (!isAdmin) return { message: "Somente administradores podem alterar a família." };
  const { error } = await supabase
    .from("families")
    .update({ name: parsed.data.name, insights_enabled: form.get("insights") === "on" })
    .eq("id", familyId);
  if (error) return { message: friendlyError(error) };
  revalidatePath(`/f/${familyId}`, "layout");
  return { ok: true, message: "Configurações salvas." };
}
