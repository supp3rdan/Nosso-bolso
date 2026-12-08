import "server-only";
import { env } from "./env";

/** Envio opcional de e-mail via Resend. Sem RESEND_API_KEY, não envia (o app segue funcionando). */
export async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
  const key = env.resendKey;
  if (!key) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.emailFrom, to: [to], subject, text }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.warn("[email] falha no envio", err);
    return false;
  }
}
