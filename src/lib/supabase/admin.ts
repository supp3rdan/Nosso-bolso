import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "../env";

/**
 * Cliente com a chave de serviço (ignora RLS). Uso restrito a:
 *  - /api/cron/notifications (gerar avisos de vencimento)
 *  - exclusão de conta (remover o login depois de anonimizar os dados)
 * Nunca importe em componentes de cliente.
 */
export function createAdminClient() {
  return createClient(env.supabaseUrl, env.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
