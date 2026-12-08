import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";

/** LGPD: portabilidade. Tudo o que a pessoa pode ver (o RLS limita às famílias dela). */
export async function GET() {
  const { supabase, user, profile } = await requireUser();
  const [families, prefs, notifications, debts, payments, participants] = await Promise.all([
    supabase.from("family_members").select("role, joined_at, families(id, name)").eq("user_id", user.id),
    supabase.from("notification_preferences").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("notifications").select("*").eq("user_id", user.id),
    supabase.from("debts").select("*"),
    supabase.from("payments").select("*"),
    supabase.from("debt_participants").select("*"),
  ]);
  const body = JSON.stringify(
    {
      exportado_em: new Date().toISOString(),
      observacao: "Valores em centavos (inteiros).",
      perfil: { ...profile, conta_criada_em: user.created_at },
      familias: families.data,
      preferencias: prefs.data,
      avisos: notifications.data,
      dividas_visiveis: debts.data,
      participacoes: participants.data,
      pagamentos_visiveis: payments.data,
    },
    null,
    2,
  );
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="meus-dados-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
