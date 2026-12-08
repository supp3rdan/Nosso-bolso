"use server";
import { revalidatePath } from "next/cache";
import { requireFamily } from "../auth";
import { friendlyError, zodFieldErrors, type ActionState } from "../errors";
import { paymentSchema, reviewSchema } from "../validation";

export async function registerPayment(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = paymentSchema.safeParse({
    debtId: form.get("debtId"),
    familyId: form.get("familyId"),
    payerId: form.get("payerId"),
    amount: form.get("amount") ?? "",
    paidAt: form.get("paidAt"),
    installmentId: form.get("installmentId") ?? "",
    note: form.get("note") ?? "",
  });
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues) };
  const p = parsed.data;
  const { supabase } = await requireFamily(p.familyId);
  const { error } = await supabase.rpc("register_payment", {
    p_debt_id: p.debtId,
    p_payer_id: p.payerId,
    p_amount_cents: p.amount,
    p_paid_at: p.paidAt,
    p_installment_id: p.installmentId || null,
    p_note: p.note || null,
  });
  if (error) return { message: friendlyError(error) };
  revalidatePath(`/f/${p.familyId}`, "layout");
  return { ok: true, message: "Pagamento registrado. Os saldos já foram atualizados." };
}

export async function reviewPayment(_: ActionState, form: FormData): Promise<ActionState> {
  const parsed = reviewSchema.safeParse({
    paymentId: form.get("paymentId"),
    familyId: form.get("familyId"),
    debtId: form.get("debtId"),
    status: form.get("status"),
    note: form.get("note") ?? "",
  });
  if (!parsed.success) return { message: "Pedido inválido." };
  const { supabase } = await requireFamily(parsed.data.familyId);
  const { error } = await supabase.rpc("review_payment", {
    p_payment_id: parsed.data.paymentId,
    p_status: parsed.data.status,
    p_note: parsed.data.note || null,
  });
  if (error) return { message: friendlyError(error) };
  revalidatePath(`/f/${parsed.data.familyId}`, "layout");
  const done = { confirmed: "Pagamento confirmado.", disputed: "Pagamento contestado. Ele deixa de contar no saldo até ser revisto.", reversed: "Pagamento estornado." };
  return { ok: true, message: done[parsed.data.status] };
}
