import { describe, expect, it } from "vitest";
import { formatBRL, parseBRL, parsePercentToBp, sumCents } from "@/lib/domain/money";

describe("parseBRL", () => {
  it.each([
    ["1.234,56", 123456],
    ["R$ 1.234,56", 123456],
    ["10", 1000],
    ["10,5", 1050],
    ["0,01", 1],
    ["1234.56", 123456],
    ["1.234", 123400],
    ["1.000.000,00", 100000000],
  ])("%s → %i centavos", (input, cents) => {
    expect(parseBRL(input)).toBe(cents);
  });

  it.each(["", "abc", "1,234", "10,555", "1.23.4", "1,2,3"])("rejeita %s", (input) => {
    expect(parseBRL(input)).toBeNull();
  });

  it("evita o erro clássico de float (0,1 + 0,2)", () => {
    expect(parseBRL("0,1")! + parseBRL("0,2")!).toBe(30);
  });
});

describe("formatBRL", () => {
  it("formata em reais", () => {
    expect(formatBRL(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
    expect(formatBRL(1).replace(/\s/g, " ")).toBe("R$ 0,01");
  });
  it("recusa valores não inteiros", () => {
    expect(() => formatBRL(1.5)).toThrow();
  });
});

describe("parsePercentToBp", () => {
  it("converte percentuais", () => {
    expect(parsePercentToBp("33,33")).toBe(3333);
    expect(parsePercentToBp("50%")).toBe(5000);
    expect(parsePercentToBp("100")).toBe(10000);
    expect(parsePercentToBp("100,01")).toBeNull();
    expect(parsePercentToBp("1,234")).toBeNull();
  });
});

describe("sumCents", () => {
  it("soma inteiros e rejeita frações", () => {
    expect(sumCents([1, 2, 3])).toBe(6);
    expect(() => sumCents([0.1])).toThrow();
  });
});
