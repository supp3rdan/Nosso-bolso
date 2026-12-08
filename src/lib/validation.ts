import { z } from "zod";
import { CATEGORIES } from "./domain/categories";
import { isIsoDate, isValidTimeZone } from "./domain/dates";
import { MAX_CENTS, parseBRL } from "./domain/money";

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Identificador inválido.");

export const passwordSchema = z
  .string()
  .min(8, "Use pelo menos 8 caracteres.")
  .max(72, "Use no máximo 72 caracteres.")
  .regex(/[A-Za-z]/, "Inclua pelo menos uma letra.")
  .regex(/\d/, "Inclua pelo menos um número.");

export const emailSchema = z.string().trim().toLowerCase().email("Digite um e-mail válido, como nome@exemplo.com.");

export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Digite seu nome.").max(120),
  email: emailSchema,
  password: passwordSchema,
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Digite sua senha."),
});

export const familySchema = z.object({
  name: z.string().trim().min(1, "Dê um nome para a família.").max(80, "Use no máximo 80 caracteres."),
});

export const inviteSchema = z.object({
  familyId: uuid,
  email: z.union([z.literal(""), emailSchema]).optional(),
  role: z.enum(["admin", "member"]).default("member"),
});

export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Digite seu nome.").max(120),
  timezone: z.string().refine(isValidTimeZone, "Fuso horário inválido."),
});

export const prefsSchema = z.object({
  due_soon: z.boolean(),
  overdue: z.boolean(),
  invitations: z.boolean(),
  payments: z.boolean(),
  email_enabled: z.boolean(),
  days_before_due: z.coerce.number().int().min(0, "Use de 0 a 30 dias.").max(30, "Use de 0 a 30 dias."),
});

const money = (label: string, { allowZero = false } = {}) =>
  z.string().transform((s, ctx) => {
    if (allowZero && s.trim() === "") return 0;
    const v = parseBRL(s);
    if (v === null || v < 0 || v > MAX_CENTS) {
      ctx.addIssue({ code: "custom", message: `${label}: digite um valor como 150,00.` });
      return z.NEVER;
    }
    if (!allowZero && v === 0) {
      ctx.addIssue({ code: "custom", message: `${label}: precisa ser maior que zero.` });
      return z.NEVER;
    }
    return v;
  });

const isoDate = (label: string) => z.string().refine(isIsoDate, `${label}: escolha uma data válida.`);

export const debtFormSchema = z.object({
  familyId: uuid,
  description: z.string().trim().min(1, "Descreva a dívida, por exemplo: Conta de luz de março.").max(140),
  category: z.enum(Object.keys(CATEGORIES) as [string, ...string[]], { message: "Escolha uma categoria." }),
  principal: money("Valor"),
  charges: money("Juros e encargos", { allowZero: true }),
  creditor: z.string().trim().max(120).optional().default(""),
  responsibleUserId: uuid,
  // Vazio = credor de fora (texto em `creditor`); preenchido = um membro da família recebe.
  creditorUserId: z.union([z.literal(""), uuid]).optional().default(""),
  participants: z.array(uuid).min(1, "Escolha pelo menos uma pessoa para dividir."),
  splitMethod: z.enum(["equal", "amount", "percent"]),
  installmentCount: z.coerce.number().int("Número de parcelas inválido.").min(1, "Mínimo de 1 parcela.").max(360, "Máximo de 360 parcelas."),
  periodicity: z.enum(["once", "weekly", "biweekly", "monthly", "yearly"]),
  firstDueDate: isoDate("Primeiro vencimento"),
  notes: z.string().trim().max(2000).optional().default(""),
  shares: z.record(z.string(), z.string()).default({}),
  percents: z.record(z.string(), z.string()).default({}),
  confirmDuplicate: z.boolean().default(false),
});
export type DebtFormInput = z.infer<typeof debtFormSchema>;

export const paymentSchema = z.object({
  debtId: uuid,
  familyId: uuid,
  payerId: uuid,
  amount: money("Valor pago"),
  paidAt: isoDate("Data do pagamento"),
  installmentId: z.union([z.literal(""), uuid]).optional(),
  note: z.string().trim().max(500).optional().default(""),
});

export const reviewSchema = z.object({
  paymentId: uuid,
  familyId: uuid,
  debtId: uuid,
  status: z.enum(["confirmed", "disputed", "reversed"]),
  note: z.string().trim().max(500).optional().default(""),
});
