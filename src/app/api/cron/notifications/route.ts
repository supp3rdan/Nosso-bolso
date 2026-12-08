import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Chamado pela Vercel Cron (vercel.json) uma vez por dia. A Vercel envia
 * "Authorization: Bearer <CRON_SECRET>". Gera os avisos de vencimento e atraso
 * (sem duplicar) e, se configurado, envia e-mails pendentes.
 */
export async function GET(request: NextRequest) {
  const secret = env.cronSecret;
  const got = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || got.length !== expected.length || !timingSafeEqual(Buffer.from(got), Buffer.from(expected))) {
    return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data: created, error } = await admin.rpc("generate_due_notifications", { p_today: null });
  if (error) {
    console.error("[cron] generate_due_notifications", error);
    return NextResponse.json({ error: "falha ao gerar avisos" }, { status: 500 });
  }

  let emailed = 0;
  if (env.resendKey) {
    const { data: pending } = await admin
      .from("notifications")
      .select("id, title, body, link, user_id, profiles(email, notification_preferences(email_enabled))")
      .is("emailed_at", null)
      .is("read_at", null)
      .gte("created_at", new Date(Date.now() - 2 * 86_400_000).toISOString())
      .limit(200);
    for (const n of pending ?? []) {
      const profile = (Array.isArray(n.profiles) ? n.profiles[0] : n.profiles) as {
        email: string | null;
        notification_preferences: { email_enabled: boolean } | { email_enabled: boolean }[] | null;
      } | null;
      const prefRaw = profile?.notification_preferences;
      const pref = Array.isArray(prefRaw) ? prefRaw[0] : prefRaw;
      if (!profile?.email || !pref?.email_enabled) continue;
      const ok = await sendEmail(profile.email, n.title, `${n.body}\n\n${n.link ? env.siteUrl + n.link : env.siteUrl}`);
      if (ok) {
        emailed++;
        await admin.from("notifications").update({ emailed_at: new Date().toISOString() }).eq("id", n.id);
      }
    }
  }
  return NextResponse.json({ created, emailed });
}
