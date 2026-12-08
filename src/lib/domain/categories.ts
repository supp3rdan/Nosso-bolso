export const CATEGORIES = {
  moradia: "Moradia",
  contas: "Contas da casa",
  mercado: "Mercado",
  saude: "Saúde",
  educacao: "Educação",
  transporte: "Transporte",
  lazer: "Lazer",
  cartao: "Cartão de crédito",
  emprestimo: "Empréstimo",
  compras: "Compras",
  impostos: "Impostos e taxas",
  outros: "Outros",
} as const;

export type Category = keyof typeof CATEGORIES;

export function categoryLabel(c: string): string {
  return (CATEGORIES as Record<string, string>)[c] ?? c;
}
