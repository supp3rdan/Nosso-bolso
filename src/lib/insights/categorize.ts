/**
 * Sugestão de categoria: classificador Naive Bayes treinado, em memória, só com o
 * histórico da própria família + um dicionário inicial de palavras-chave.
 * Nada sai do servidor da aplicação e nada é usado para treinar modelos externos.
 * É só uma sugestão: a pessoa sempre pode escolher outra categoria.
 */
import { categoryLabel, type Category } from "../domain/categories";
import { jaccard, tokens } from "./text";

const SEED: Record<Category, string[]> = {
  moradia: ["aluguel", "condominio", "iptu", "reforma", "conserto", "geladeira", "moveis", "pedreiro", "encanador"],
  contas: ["luz", "energia", "agua", "gas", "internet", "telefone", "celular", "enel", "sabesp", "streaming", "netflix"],
  mercado: ["mercado", "supermercado", "feira", "padaria", "acougue", "hortifruti", "atacadao", "compras do mes"],
  saude: ["farmacia", "remedio", "medico", "consulta", "exame", "dentista", "plano de saude", "hospital", "psicologo"],
  educacao: ["escola", "faculdade", "mensalidade", "curso", "material escolar", "livros", "uniforme"],
  transporte: ["gasolina", "combustivel", "uber", "onibus", "metro", "estacionamento", "oficina", "pneu", "ipva", "seguro carro"],
  lazer: ["viagem", "passagem", "hotel", "restaurante", "cinema", "show", "presente", "festa", "aniversario"],
  cartao: ["cartao", "fatura", "nubank", "credito"],
  emprestimo: ["emprestimo", "financiamento", "consignado", "divida", "acordo", "parcelamento"],
  compras: ["roupa", "sapato", "eletronico", "notebook", "televisao", "loja", "magazine", "shopee", "amazon"],
  impostos: ["imposto", "taxa", "multa", "licenciamento", "darf", "irpf", "cartorio"],
  outros: [],
};

export interface CategorySuggestion {
  category: Category;
  label: string;
  confidence: number; // 0..1
  reason: string;
}

interface Doc {
  category: string;
  tokens: string[];
  text: string;
  fromHistory: boolean;
}

export function suggestCategory(
  description: string,
  history: { description: string; category: string }[] = [],
): CategorySuggestion | null {
  const query = tokens(description);
  if (query.length === 0) return null;

  const docs: Doc[] = [
    ...Object.entries(SEED).flatMap(([category, words]) =>
      words.map((w) => ({ category, tokens: tokens(w), text: w, fromHistory: false })),
    ),
    // O histórico da família pesa mais que o dicionário inicial.
    ...history.flatMap((h) => {
      const d = { category: h.category, tokens: tokens(h.description), text: h.description, fromHistory: true };
      return [d, d, d];
    }),
  ].filter((d) => d.tokens.length > 0);

  const vocab = new Set(docs.flatMap((d) => d.tokens));
  const byCat = new Map<string, { docs: number; counts: Map<string, number>; total: number }>();
  for (const d of docs) {
    const c = byCat.get(d.category) ?? { docs: 0, counts: new Map(), total: 0 };
    c.docs++;
    for (const t of d.tokens) {
      c.counts.set(t, (c.counts.get(t) ?? 0) + 1);
      c.total++;
    }
    byCat.set(d.category, c);
  }

  // Só considera categorias em que alguma palavra da descrição aparece.
  const known = query.filter((t) => vocab.has(t));
  if (known.length === 0) return null;

  const scores: { category: string; logp: number }[] = [];
  for (const [category, c] of byCat) {
    if (!known.some((t) => c.counts.has(t))) continue;
    let logp = Math.log(c.docs / docs.length);
    for (const t of known) logp += Math.log(((c.counts.get(t) ?? 0) + 1) / (c.total + vocab.size));
    scores.push({ category, logp });
  }
  if (scores.length === 0) return null;
  const max = Math.max(...scores.map((s) => s.logp));
  const z = scores.reduce((a, s) => a + Math.exp(s.logp - max), 0);
  scores.sort((a, b) => b.logp - a.logp);
  const best = scores[0];
  const confidence = 1 / z;
  if (!(best.category in SEED) || confidence < 0.4) return null;

  const similar = history
    .filter((h) => h.category === best.category)
    .map((h) => ({ h, s: jaccard(h.description, description) }))
    .sort((a, b) => b.s - a.s)[0];
  const matched = known.filter((t) => byCat.get(best.category)!.counts.has(t));
  const reason =
    similar && similar.s >= 0.3
      ? `Parecida com "${similar.h.description}", que vocês colocaram em ${categoryLabel(best.category)}.`
      : `A descrição tem ${matched.length > 1 ? "as palavras" : "a palavra"} ${matched.map((t) => `"${t}"`).join(", ")}.`;

  return { category: best.category as Category, label: categoryLabel(best.category), confidence, reason };
}
