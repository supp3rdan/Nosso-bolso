/**
 * Dinheiro sempre em centavos inteiros. Nunca usamos float para somar,
 * dividir ou comparar valores; só convertemos para texto na exibição.
 */
export type Cents = number;

export const MAX_CENTS = 100_000_000_000; // R$ 1 bilhão

export function assertCents(value: number, label = "valor"): asserts value is Cents {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${label} precisa ser um número inteiro de centavos`);
}

/**
 * Converte o que a pessoa digitou ("1.234,56", "R$ 10", "10,5", "1234.56") em centavos.
 * Retorna null se não for um valor válido (mais de 2 casas decimais, letras, vazio...).
 */
export function parseBRL(input: string): Cents | null {
  let s = input.replace(/R\$/gi, "").replace(/\s| /g, "");
  if (!s) return null;
  let negative = false;
  if (s.startsWith("-")) {
    negative = true;
    s = s.slice(1);
  }
  let intPart: string;
  let decPart = "";
  if (s.includes(",")) {
    if (!/^\d{1,3}(\.\d{3})*,\d{0,2}$|^\d+,\d{0,2}$/.test(s)) return null;
    [intPart, decPart] = s.split(",");
    intPart = intPart.replace(/\./g, "");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    intPart = s.replace(/\./g, ""); // "1.234" = mil duzentos e trinta e quatro reais
  } else if (/^\d+(\.\d{1,2})?$/.test(s)) {
    [intPart, decPart = ""] = s.split(".");
  } else {
    return null;
  }
  if (!intPart) intPart = "0";
  const cents = Number(intPart) * 100 + Number((decPart + "00").slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return null;
  return negative ? -cents : cents;
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatBRL(cents: Cents): string {
  assertCents(cents);
  // Divide por 100 só para exibir; cents é inteiro, então o resultado é exato até 2 casas.
  return brl.format(cents / 100);
}

/** "12,5" ou "12.5" ou "12,50%" → 1250 pontos-base (1/100 de ponto percentual). */
export function parsePercentToBp(input: string): number | null {
  const s = input.replace("%", "").replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const [i, d = ""] = s.split(".");
  const bp = Number(i) * 100 + Number((d + "00").slice(0, 2));
  return bp <= 10000 ? bp : null;
}

export function formatBp(bp: number): string {
  return `${(bp / 100).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;
}

export function sumCents(values: Cents[]): Cents {
  let total = 0;
  for (const v of values) {
    assertCents(v);
    total += v;
  }
  assertCents(total, "soma");
  return total;
}
