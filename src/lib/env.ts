import "server-only";
import { headers } from "next/headers";

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}. Veja .env.example.`);
  return value;
}

export const env = {
  get supabaseUrl() {
    return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
  },
  get supabaseAnonKey() {
    return required("NEXT_PUBLIC_SUPABASE_ANON_KEY", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  },
  get serviceRoleKey() {
    return required("SUPABASE_SERVICE_ROLE_KEY", process.env.SUPABASE_SERVICE_ROLE_KEY);
  },
  /** URL pública do site sem depender da requisição (ex.: cron). Prefira `requestSiteUrl()`. */
  get siteUrl() {
    return configuredSiteUrl() ?? "http://localhost:3000";
  },
  get cronSecret() {
    return process.env.CRON_SECRET;
  },
  get resendKey() {
    return process.env.RESEND_API_KEY || null;
  },
  get emailFrom() {
    return process.env.EMAIL_FROM ?? "Finanças em Família <onboarding@resend.dev>";
  },
};

const LOCALHOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

function configuredSiteUrl(): string | null {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "");
  if (explicit) return explicit;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  return vercel ? `https://${vercel}` : null;
}

/**
 * URL pública do site para links enviados a outras pessoas (convites, e-mails).
 * Usa NEXT_PUBLIC_SITE_URL quando ela aponta para um domínio real; senão, o
 * endereço pelo qual o usuário está acessando o site agora. Assim um link
 * nunca sai como "localhost" quando o site está publicado.
 */
export async function requestSiteUrl(): Promise<string> {
  const configured = configuredSiteUrl();
  if (configured && !LOCALHOST_RE.test(configured)) return configured;
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host")?.split(",")[0].trim() || h.get("host");
    if (host && /^[a-z0-9.-]+(:\d+)?$/i.test(host)) {
      const proto = h.get("x-forwarded-proto")?.split(",")[0].trim() || (host.startsWith("localhost") ? "http" : "https");
      return `${proto === "http" ? "http" : "https"}://${host}`;
    }
  } catch {
    // fora de uma requisição (ex.: scripts): cai no valor configurado
  }
  return configured ?? "http://localhost:3000";
}
