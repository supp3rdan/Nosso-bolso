"use server";
import { redirect } from "next/navigation";
import { requestSiteUrl } from "../env";
import { zodFieldErrors, type ActionState } from "../errors";
import { createClient } from "../supabase/server";
import { emailSchema, passwordSchema, signInSchema, signUpSchema } from "../validation";

const EMAIL_LIMIT_MESSAGE =
  "Não conseguimos enviar o e-mail de confirmação agora porque o site atingiu o limite de envios. O problema é nosso, não seu: tente de novo mais tarde ou avise quem te convidou.";

/** Só aceita caminhos internos, para não virar redirecionamento aberto. */
function safeNext(value: FormDataEntryValue | null, fallback = "/familias") {
  const s = typeof value === "string" ? value : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : fallback;
}

export async function signUp(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = signUpSchema.safeParse({ fullName: form.get("fullName"), email: form.get("email"), password: form.get("password") });
  const data = { fullName: String(form.get("fullName") ?? ""), email: String(form.get("email") ?? "") };
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues), data };
  const supabase = await createClient();
  const next = safeNext(form.get("next"));
  const { data: signUpData, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${await requestSiteUrl()}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) {
    if (error.code === "weak_password") return { fieldErrors: { password: "Essa senha é fácil de adivinhar. Tente outra." }, data };
    if (error.code === "over_email_send_rate_limit") {
      // Limite de e-mails do PROJETO (SMTP padrão do Supabase: ~2/hora), não da pessoa.
      console.error("[signUp] limite de envio de e-mails do Supabase atingido. Configure SMTP próprio.", error);
      return { message: EMAIL_LIMIT_MESSAGE, data };
    }
    if (error.status === 429) return { message: "Muitas tentativas. Aguarde alguns minutos e tente de novo.", data };
    console.error("[signUp]", error);
    return { message: "Não foi possível criar a conta agora. Tente de novo em instantes.", data };
  }
  // Confirmação de e-mail desligada no Supabase: a conta já vem com sessão, entra direto.
  if (signUpData.session) redirect(next);
  // Mesma resposta para e-mail novo ou já cadastrado (não revelamos quem tem conta).
  return { ok: true, message: `Quase lá! Enviamos um link de confirmação para ${parsed.data.email}. Abra o e-mail para ativar sua conta.` };
}

export async function signIn(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = signInSchema.safeParse({ email: form.get("email"), password: form.get("password") });
  const data = { email: String(form.get("email") ?? "") };
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues), data };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    if (error.code === "email_not_confirmed") return { message: "Confirme seu e-mail antes de entrar. Procure o link que enviamos (veja também o spam).", data };
    if (error.status === 429) return { message: "Muitas tentativas. Aguarde alguns minutos e tente de novo.", data };
    return { message: "E-mail ou senha incorretos.", data };
  }
  redirect(safeNext(form.get("next")));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/entrar");
}

export async function requestPasswordReset(_: ActionState, form: FormData): Promise<ActionState> {
  const email = emailSchema.safeParse(form.get("email"));
  if (!email.success) return { fieldErrors: { email: email.error.issues[0].message }, data: { email: String(form.get("email") ?? "") } };
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email.data, {
    redirectTo: `${await requestSiteUrl()}/auth/confirm?next=/redefinir-senha`,
  });
  if (error?.code === "over_email_send_rate_limit") {
    console.error("[requestPasswordReset] limite de envio de e-mails do Supabase atingido. Configure SMTP próprio.", error);
    return { message: EMAIL_LIMIT_MESSAGE, data: { email: email.data } };
  }
  return { ok: true, message: "Se houver uma conta com esse e-mail, você vai receber um link para criar uma nova senha." };
}

export async function updatePassword(_: ActionState, form: FormData): Promise<ActionState> {
  const pwd = passwordSchema.safeParse(form.get("password"));
  if (!pwd.success) return { fieldErrors: { password: pwd.error.issues[0].message } };
  if (form.get("password") !== form.get("confirm")) return { fieldErrors: { confirm: "As senhas não são iguais." } };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: pwd.data });
  if (error) return { message: "O link expirou. Peça um novo em “Esqueci minha senha”." };
  redirect("/familias?senha=alterada");
}
