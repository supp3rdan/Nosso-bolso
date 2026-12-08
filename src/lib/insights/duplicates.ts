import { diffDays, type IsoDate } from "../domain/dates";
import { formatBRL } from "../domain/money";
import { jaccard } from "./text";

export interface ExistingDebt {
  id: string;
  description: string;
  totalCents: number;
  date: IsoDate; // data de criação ou primeiro vencimento
}

export interface DuplicateHint {
  id: string;
  description: string;
  score: number;
  reasons: string[];
}

/** Aponta registros que podem ser o mesmo lançamento. Nunca bloqueia: só avisa. */
export function findPossibleDuplicates(
  candidate: { description: string; totalCents: number; date: IsoDate },
  existing: ExistingDebt[],
): DuplicateHint[] {
  const out: DuplicateHint[] = [];
  for (const e of existing) {
    const reasons: string[] = [];
    let score = 0;
    const amountDiff = Math.abs(e.totalCents - candidate.totalCents);
    if (amountDiff === 0) {
      score += 0.45;
      reasons.push(`mesmo valor (${formatBRL(e.totalCents)})`);
    } else if (amountDiff <= Math.max(100, candidate.totalCents * 0.01)) {
      score += 0.25;
      reasons.push(`valor quase igual (${formatBRL(e.totalCents)})`);
    }
    const days = Math.abs(diffDays(e.date, candidate.date));
    if (days <= 3) {
      score += 0.25;
      reasons.push(days === 0 ? "mesma data" : `datas com ${days} dia(s) de diferença`);
    } else if (days <= 10) {
      score += 0.1;
      reasons.push(`datas próximas (${days} dias)`);
    }
    const sim = jaccard(e.description, candidate.description);
    if (sim >= 0.5) {
      score += 0.3 * sim + 0.05;
      reasons.push("descrição parecida");
    }
    if (score >= 0.65) out.push({ id: e.id, description: e.description, score: Math.min(score, 1), reasons });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 3);
}
