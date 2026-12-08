import { assertCents, formatBRL, formatBp, type Cents } from "./money";

export type SplitMethod = "equal" | "amount" | "percent";

export interface SplitParticipantInput {
  userId: string;
  name?: string;
  amountCents?: Cents; // para "amount"
  percentBp?: number; // para "percent" (10000 = 100%)
}

export interface Share {
  userId: string;
  shareCents: Cents;
  percentBp: number | null;
}

export interface SplitResult {
  shares: Share[];
  /** Passo a passo legível, para mostrar como a conta foi feita. */
  explanation: string[];
}

export class SplitError extends Error {}

const label = (p: SplitParticipantInput) => p.name ?? p.userId.slice(0, 8);

function ensureParticipants(ps: SplitParticipantInput[]) {
  if (ps.length === 0) throw new SplitError("Escolha pelo menos uma pessoa para dividir.");
  const ids = new Set(ps.map((p) => p.userId));
  if (ids.size !== ps.length) throw new SplitError("A mesma pessoa aparece mais de uma vez.");
}

/** Igualitária: total ÷ n; os centavos que sobram vão, um a um, para as primeiras pessoas da lista. */
export function splitEqual(totalCents: Cents, ps: SplitParticipantInput[]): SplitResult {
  assertCents(totalCents, "total");
  ensureParticipants(ps);
  const n = ps.length;
  const base = Math.floor(totalCents / n);
  const remainder = totalCents - base * n;
  const shares = ps.map((p, i) => ({ userId: p.userId, shareCents: base + (i < remainder ? 1 : 0), percentBp: null }));
  const explanation = [`${formatBRL(totalCents)} ÷ ${n} ${n === 1 ? "pessoa" : "pessoas"} = ${formatBRL(base)} para cada.`];
  if (remainder > 0) {
    const who = ps.slice(0, remainder).map(label).join(", ");
    explanation.push(
      `Sobra${remainder > 1 ? "m" : ""} ${remainder} centavo${remainder > 1 ? "s" : ""}, que ${remainder > 1 ? "vão" : "vai"} para: ${who} (1 centavo cada).`,
    );
  }
  return { shares, explanation };
}

/** Por valor definido: cada pessoa recebe exatamente o valor informado; a soma precisa bater com o total. */
export function splitByAmount(totalCents: Cents, ps: SplitParticipantInput[]): SplitResult {
  assertCents(totalCents, "total");
  ensureParticipants(ps);
  let sum = 0;
  for (const p of ps) {
    if (p.amountCents == null || !Number.isSafeInteger(p.amountCents) || p.amountCents < 0) {
      throw new SplitError(`Informe um valor válido para ${label(p)}.`);
    }
    sum += p.amountCents;
  }
  if (sum !== totalCents) {
    const diff = totalCents - sum;
    throw new SplitError(
      diff > 0
        ? `Faltam ${formatBRL(diff)} para fechar o total de ${formatBRL(totalCents)}.`
        : `A divisão passou ${formatBRL(-diff)} do total de ${formatBRL(totalCents)}.`,
    );
  }
  return {
    shares: ps.map((p) => ({ userId: p.userId, shareCents: p.amountCents!, percentBp: null })),
    explanation: ps.map((p) => `${label(p)}: ${formatBRL(p.amountCents!)} (valor definido).`),
  };
}

/**
 * Por percentual: total × % arredondado para baixo; os centavos restantes vão para quem
 * teve a maior parte fracionária descartada (método do maior resto). Soma sempre bate.
 */
export function splitByPercent(totalCents: Cents, ps: SplitParticipantInput[]): SplitResult {
  assertCents(totalCents, "total");
  ensureParticipants(ps);
  let bpSum = 0;
  for (const p of ps) {
    if (p.percentBp == null || !Number.isInteger(p.percentBp) || p.percentBp < 0 || p.percentBp > 10000) {
      throw new SplitError(`Informe um percentual válido para ${label(p)}.`);
    }
    bpSum += p.percentBp;
  }
  if (bpSum !== 10000) {
    throw new SplitError(`Os percentuais somam ${formatBp(bpSum)}; precisam somar 100%.`);
  }
  const total = BigInt(totalCents);
  const rows = ps.map((p, index) => {
    const product = total * BigInt(p.percentBp!);
    return { p, index, base: Number(product / 10000n), rest: Number(product % 10000n) };
  });
  let remainder = totalCents - rows.reduce((a, r) => a + r.base, 0);
  const order = [...rows].sort((a, b) => b.rest - a.rest || a.index - b.index);
  const extra = new Map<number, number>();
  for (const r of order) {
    if (remainder <= 0) break;
    extra.set(r.index, 1);
    remainder--;
  }
  const shares = rows.map((r) => ({
    userId: r.p.userId,
    shareCents: r.base + (extra.get(r.index) ?? 0),
    percentBp: r.p.percentBp!,
  }));
  const explanation = rows.map((r) => {
    const got = shares[r.index].shareCents;
    const note = got !== r.base ? " (+1 centavo do arredondamento)" : "";
    return `${label(r.p)}: ${formatBp(r.p.percentBp!)} de ${formatBRL(totalCents)} = ${formatBRL(got)}${note}.`;
  });
  return { shares, explanation };
}

export function computeSplit(totalCents: Cents, method: SplitMethod, ps: SplitParticipantInput[]): SplitResult {
  if (totalCents <= 0) throw new SplitError("Informe um valor total maior que zero.");
  switch (method) {
    case "equal":
      return splitEqual(totalCents, ps);
    case "amount":
      return splitByAmount(totalCents, ps);
    case "percent":
      return splitByPercent(totalCents, ps);
    default:
      throw new SplitError("Forma de divisão inválida.");
  }
}

export const SPLIT_METHOD_LABELS: Record<SplitMethod, string> = {
  equal: "Partes iguais",
  amount: "Valor por pessoa",
  percent: "Percentual por pessoa",
};
