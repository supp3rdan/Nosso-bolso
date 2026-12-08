import { describe, expect, it } from "vitest";
import { computeSplit, SplitError, splitByPercent, splitEqual } from "@/lib/domain/split";

const ana = { userId: "a", name: "Ana" };
const bia = { userId: "b", name: "Bia" };
const caio = { userId: "c", name: "Caio" };
const total = (r: { shares: { shareCents: number }[] }) => r.shares.reduce((s, x) => s + x.shareCents, 0);

describe("divisão igualitária", () => {
  it("R$ 100,00 entre 3 → 33,34 / 33,33 / 33,33", () => {
    const r = splitEqual(10000, [ana, bia, caio]);
    expect(r.shares.map((s) => s.shareCents)).toEqual([3334, 3333, 3333]);
    expect(total(r)).toBe(10000);
    expect(r.explanation.join(" ")).toContain("Ana");
  });

  it("soma sempre bate, para vários totais e tamanhos", () => {
    for (let t = 1; t < 2000; t += 37) {
      for (let n = 1; n <= 7; n++) {
        const ps = Array.from({ length: n }, (_, i) => ({ userId: String(i) }));
        const r = splitEqual(t, ps);
        expect(total(r)).toBe(t);
        const vals = r.shares.map((s) => s.shareCents);
        expect(Math.max(...vals) - Math.min(...vals)).toBeLessThanOrEqual(1);
      }
    }
  });

  it("rejeita pessoa repetida", () => {
    expect(() => splitEqual(100, [ana, ana])).toThrow(SplitError);
  });
});

describe("divisão por valor", () => {
  it("aceita quando a soma bate", () => {
    const r = computeSplit(10000, "amount", [
      { ...ana, amountCents: 7000 },
      { ...bia, amountCents: 3000 },
    ]);
    expect(r.shares.map((s) => s.shareCents)).toEqual([7000, 3000]);
  });
  it("explica quanto falta", () => {
    expect(() =>
      computeSplit(10000, "amount", [
        { ...ana, amountCents: 7000 },
        { ...bia, amountCents: 2000 },
      ]),
    ).toThrow(/Faltam R\$\s10,00/);
  });
});

describe("divisão por percentual", () => {
  it("33,33% + 33,33% + 33,34% de R$ 100,00 fecha o total", () => {
    const r = splitByPercent(10000, [
      { ...ana, percentBp: 3333 },
      { ...bia, percentBp: 3333 },
      { ...caio, percentBp: 3334 },
    ]);
    expect(total(r)).toBe(10000);
    expect(r.shares.map((s) => s.shareCents)).toEqual([3333, 3333, 3334]);
  });

  it("distribui o resto pelo maior resto", () => {
    // R$ 0,10 em 50/50 com 3 pessoas? Usamos 1/3 aproximado: 3334, 3333, 3333 bp de 10 centavos
    const r = splitByPercent(10, [
      { ...ana, percentBp: 3333 },
      { ...bia, percentBp: 3333 },
      { ...caio, percentBp: 3334 },
    ]);
    expect(total(r)).toBe(10);
    expect(r.shares.map((s) => s.shareCents)).toEqual([3, 3, 4]);
  });

  it("exige 100%", () => {
    expect(() =>
      splitByPercent(100, [
        { ...ana, percentBp: 5000 },
        { ...bia, percentBp: 4000 },
      ]),
    ).toThrow(/100%/);
  });

  it("valores grandes não perdem precisão", () => {
    const r = splitByPercent(99_999_999_999, [
      { ...ana, percentBp: 1 },
      { ...bia, percentBp: 9999 },
    ]);
    expect(total(r)).toBe(99_999_999_999);
  });
});
