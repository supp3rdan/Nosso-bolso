import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { todayInTimeZone } from "./domain/dates";
import { createClient } from "./supabase/server";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  timezone: string;
}

/** Sessão atual, validada no servidor do Supabase (getUser, não só o cookie). */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
});

export const requireUser = cache(async () => {
  const { supabase, user } = await getSession();
  if (!user) redirect("/entrar");
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, email, timezone")
    .eq("id", user.id)
    .single<Profile>();
  const p: Profile = profile ?? { id: user.id, full_name: user.email ?? "Você", email: user.email ?? null, timezone: "America/Sao_Paulo" };
  return { supabase, user, profile: p, today: todayInTimeZone(p.timezone) };
});

export interface FamilyRow {
  id: string;
  name: string;
  timezone: string;
  insights_enabled: boolean;
  created_at: string;
}

/**
 * Confere no servidor que a pessoa é membro da família. Quem não é membro recebe
 * 404 (não revelamos se a família existe). O RLS protege de novo no banco.
 */
export const requireFamily = cache(async (familyId: string) => {
  if (!UUID_RE.test(familyId)) notFound();
  const ctx = await requireUser();
  const [{ data: membership, error: e1 }, { data: family, error: e2 }] = await Promise.all([
    ctx.supabase.from("family_members").select("role").eq("family_id", familyId).eq("user_id", ctx.user.id).maybeSingle<{ role: "admin" | "member" }>(),
    ctx.supabase.from("families").select("id, name, timezone, insights_enabled, created_at").eq("id", familyId).maybeSingle<FamilyRow>(),
  ]);
  // Erro de banco (ex.: permissão faltando) fica registrado nos logs da Vercel,
  // em vez de virar um "não encontrado" silencioso.
  if (e1 || e2) console.error("[requireFamily] falha ao ler a família", { familyId, e1, e2 });
  if (!membership || !family) notFound();
  return { ...ctx, family, role: membership.role, isAdmin: membership.role === "admin" };
});
