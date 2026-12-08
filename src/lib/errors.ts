/** Mensagens de erro compreensíveis. As funções do banco já falam português. */
const OWN_CODES = new Set(["P0001", "P0002", "22023", "42501", "23505", "28000"]);

export function friendlyError(error: { code?: string; message?: string } | null | undefined, fallback?: string): string {
  if (!error) return fallback ?? "Algo deu errado. Tente de novo.";
  if (error.code && OWN_CODES.has(error.code) && error.message) return error.message;
  if (error.message?.includes("Failed to fetch") || error.message?.includes("fetch failed")) {
    return "Sem conexão com o servidor. Confira sua internet e tente de novo; nada foi salvo.";
  }
  console.error("[erro inesperado]", error);
  return fallback ?? "Não foi possível concluir agora. Tente de novo em instantes; nada foi alterado.";
}

export type ActionState = {
  ok?: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  duplicates?: { id: string; description: string; reasons: string[] }[];
  data?: Record<string, string>;
};

export function zodFieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? "form");
    out[k] ??= i.message;
  }
  return out;
}
