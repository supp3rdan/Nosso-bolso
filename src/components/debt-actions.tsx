"use client";
import { useActionState, useMemo, useState } from "react";
import { cancelDebt, updateDebtDetails, updateDebtSplit, uploadAttachment } from "@/lib/actions/debts";
import { registerPayment, reviewPayment } from "@/lib/actions/payments";
import { CATEGORIES } from "@/lib/domain/categories";
import { formatBRL, parseBRL, parsePercentToBp } from "@/lib/domain/money";
import { computeSplit, SPLIT_METHOD_LABELS, type SplitMethod } from "@/lib/domain/split";
import type { ActionState } from "@/lib/errors";
import { a11y, Field, FormMessage, SubmitButton } from "./form";

const initial: ActionState = {};

export function PaymentForm(props: {
  familyId: string;
  debtId: string;
  members: { userId: string; name: string }[];
  defaultPayer: string;
  remainingCents: number;
  installments: { id: string; number: number; remainingCents: number; label: string }[];
  today: string;
}) {
  const [state, action] = useActionState(registerPayment, initial);
  const firstOpen = props.installments[0];
  const [installmentId, setInstallmentId] = useState(firstOpen?.id ?? "");
  const [amount, setAmount] = useState(firstOpen ? formatBRL(firstOpen.remainingCents).replace(/[^\d,.]/g, "") : "");
  const [payer, setPayer] = useState(props.defaultPayer);
  const [paidAt, setPaidAt] = useState(props.today);
  const [note, setNote] = useState("");
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <input type="hidden" name="familyId" value={props.familyId} />
      <input type="hidden" name="debtId" value={props.debtId} />
      <FormMessage state={state} />
      <Field label="Parcela" name="installmentId" hint={`Falta ${formatBRL(props.remainingCents)} no total. Pagamentos quitam as parcelas em ordem.`}>
        <select
          value={installmentId}
          onChange={(ev) => {
            setInstallmentId(ev.target.value);
            const i = props.installments.find((x) => x.id === ev.target.value);
            if (i) setAmount(formatBRL(i.remainingCents).replace(/[^\d,.]/g, ""));
          }}
          {...a11y("installmentId", undefined, true)}
        >
          {props.installments.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
          <option value="">Sem parcela específica</option>
        </select>
      </Field>
      <div className="inline">
        <Field label="Valor pago (R$)" name="amount" error={e.amount}>
          <input inputMode="decimal" className="money-input" value={amount} onChange={(ev) => setAmount(ev.target.value)} {...a11y("amount", e.amount)} />
        </Field>
        <Field label="Data do pagamento" name="paidAt" error={e.paidAt}>
          <input type="date" value={paidAt} max={props.today} onChange={(ev) => setPaidAt(ev.target.value)} {...a11y("paidAt", e.paidAt)} />
        </Field>
      </div>
      <Field label="Quem pagou" name="payerId">
        <select value={payer} onChange={(ev) => setPayer(ev.target.value)} {...a11y("payerId")}>
          {props.members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
        </select>
      </Field>
      <Field label="Observação (opcional)" name="note" hint="Ex.: Pix, boleto, comprovante no grupo.">
        <input type="text" maxLength={500} value={note} onChange={(ev) => setNote(ev.target.value)} {...a11y("note", undefined, true)} />
      </Field>
      <SubmitButton pending="Registrando…">Registrar pagamento</SubmitButton>
    </form>
  );
}

export function ReviewButtons({ familyId, debtId, paymentId, canConfirm, canDispute, canReverse }: {
  familyId: string; debtId: string; paymentId: string; canConfirm: boolean; canDispute: boolean; canReverse: boolean;
}) {
  const [state, action] = useActionState(reviewPayment, initial);
  const [mode, setMode] = useState<"" | "disputed" | "reversed">("");
  if (!canConfirm && !canDispute && !canReverse) return null;
  return (
    <form action={action} className="small">
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="debtId" value={debtId} />
      <input type="hidden" name="paymentId" value={paymentId} />
      <FormMessage state={state} />
      {mode ? (
        <div className="inline">
          <input type="hidden" name="status" value={mode} />
          <div className="field">
            <label htmlFor={`note-${paymentId}`}>{mode === "disputed" ? "Por que contestar?" : "Motivo do estorno"}</label>
            <input id={`note-${paymentId}`} name="note" required minLength={3} maxLength={500} />
          </div>
          <div className="field" style={{ flex: "0 0 auto" }}>
            <div className="actions">
              <SubmitButton className={`small ${mode === "reversed" ? "danger" : ""}`}>{mode === "disputed" ? "Contestar" : "Estornar"}</SubmitButton>
              <button type="button" className="btn link" onClick={() => setMode("")}>Voltar</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="actions" style={{ marginTop: 0 }}>
          {canConfirm && <SubmitButton name="status" value="confirmed" className="small secondary">Confirmar</SubmitButton>}
          {canDispute && <button type="button" className="btn link" onClick={() => setMode("disputed")}>Contestar</button>}
          {canReverse && <button type="button" className="btn link" onClick={() => setMode("reversed")}>Estornar</button>}
        </div>
      )}
    </form>
  );
}

export function EditDetailsForm(props: { familyId: string; debtId: string; description: string; category: string; creditor: string; notes: string; memberCreditor?: boolean }) {
  const [state, action] = useActionState(updateDebtDetails, initial);
  const [v, setV] = useState({ description: props.description, category: props.category, creditor: props.creditor, notes: props.notes });
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <input type="hidden" name="familyId" value={props.familyId} />
      <input type="hidden" name="debtId" value={props.debtId} />
      <FormMessage state={state} />
      <Field label="Descrição" name="description" error={e.description}>
        <input value={v.description} maxLength={140} onChange={(ev) => setV({ ...v, description: ev.target.value })} {...a11y("description", e.description)} />
      </Field>
      <Field label="Categoria" name="category">
        <select value={v.category} onChange={(ev) => setV({ ...v, category: ev.target.value })} {...a11y("category")}>
          {Object.entries(CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </Field>
      {!props.memberCreditor && (
        <Field label="Credor" name="creditor">
          <input value={v.creditor} maxLength={120} onChange={(ev) => setV({ ...v, creditor: ev.target.value })} {...a11y("creditor")} />
        </Field>
      )}
      <Field label="Observações" name="notes">
        <textarea value={v.notes} maxLength={2000} onChange={(ev) => setV({ ...v, notes: ev.target.value })} {...a11y("notes")} />
      </Field>
      <SubmitButton>Salvar alterações</SubmitButton>
    </form>
  );
}

export function EditSplitForm(props: {
  familyId: string;
  debtId: string;
  totalCents: number;
  members: { userId: string; name: string }[];
  current: { userId: string; shareCents: number; percentBp: number | null }[];
  method: SplitMethod;
}) {
  const [state, action] = useActionState(updateDebtSplit, initial);
  const active = props.current.filter((c) => c.shareCents > 0).map((c) => c.userId);
  const [participants, setParticipants] = useState<string[]>(active);
  const [method, setMethod] = useState<SplitMethod>(props.method);
  const [shares, setShares] = useState<Record<string, string>>(
    Object.fromEntries(props.current.map((c) => [c.userId, formatBRL(c.shareCents).replace(/[^\d,.]/g, "")])),
  );
  const [percents, setPercents] = useState<Record<string, string>>(
    Object.fromEntries(props.current.map((c) => [c.userId, c.percentBp != null ? String(c.percentBp / 100).replace(".", ",") : ""])),
  );
  const names = Object.fromEntries(props.members.map((m) => [m.userId, m.name]));
  const preview = useMemo(() => {
    try {
      return computeSplit(
        props.totalCents,
        method,
        props.members.filter((m) => participants.includes(m.userId)).map((m) => ({
          userId: m.userId,
          name: m.name,
          amountCents: method === "amount" ? (parseBRL(shares[m.userId] ?? "") ?? -1) : undefined,
          percentBp: method === "percent" ? (parsePercentToBp(percents[m.userId] ?? "") ?? -1) : undefined,
        })),
      );
    } catch (err) {
      return { error: (err as Error).message };
    }
  }, [participants, method, shares, percents, props.members, props.totalCents]);

  return (
    <form action={action} noValidate>
      <input type="hidden" name="familyId" value={props.familyId} />
      <input type="hidden" name="debtId" value={props.debtId} />
      <input type="hidden" name="totalCents" value={props.totalCents} />
      <FormMessage state={state} />
      <fieldset>
        <legend>Quem participa</legend>
        {props.members.map((m) => (
          <label key={m.userId} className="check">
            <input type="checkbox" name="participants" value={m.userId} checked={participants.includes(m.userId)}
              onChange={() => setParticipants((ps) => (ps.includes(m.userId) ? ps.filter((x) => x !== m.userId) : [...ps, m.userId]))} />
            <span>{m.name}</span>
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Forma de divisão</legend>
        <div className="segmented">
          {(Object.keys(SPLIT_METHOD_LABELS) as SplitMethod[]).map((k) => (
            <label key={k}><input type="radio" name="splitMethod" value={k} checked={method === k} onChange={() => setMethod(k)} />{SPLIT_METHOD_LABELS[k]}</label>
          ))}
        </div>
      </fieldset>
      {method !== "equal" && (
        <div className="inline">
          {props.members.filter((m) => participants.includes(m.userId)).map((m) => (
            <div className="field" key={m.userId}>
              <label htmlFor={`e-${m.userId}`}>{m.name} ({method === "amount" ? "R$" : "%"})</label>
              {method === "amount" ? (
                <input id={`e-${m.userId}`} className="money-input" inputMode="decimal" name={`share_${m.userId}`} value={shares[m.userId] ?? ""} onChange={(ev) => setShares({ ...shares, [m.userId]: ev.target.value })} />
              ) : (
                <input id={`e-${m.userId}`} className="money-input" inputMode="decimal" name={`percent_${m.userId}`} value={percents[m.userId] ?? ""} onChange={(ev) => setPercents({ ...percents, [m.userId]: ev.target.value })} />
              )}
            </div>
          ))}
        </div>
      )}
      <div className="preview" aria-live="polite" style={{ marginBottom: 12 }}>
        {"error" in preview ? <p className="muted">{preview.error}</p> : preview.explanation.map((l, i) => <p key={i} className="formula">{l}</p>)}
        {!("error" in preview) && <p className="small muted">{preview.shares.map((s) => `${names[s.userId]}: ${formatBRL(s.shareCents)}`).join(" · ")}</p>}
      </div>
      <SubmitButton>Salvar nova divisão</SubmitButton>
    </form>
  );
}

export function CancelDebtForm({ familyId, debtId }: { familyId: string; debtId: string }) {
  const [state, action] = useActionState(cancelDebt, initial);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action}>
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="debtId" value={debtId} />
      <FormMessage state={state} />
      <p className="small muted">A dívida deixa de contar nos saldos, mas continua no histórico com o motivo. Não é possível desfazer.</p>
      <Field label="Motivo do cancelamento" name="reason">
        <input required minLength={3} maxLength={300} {...a11y("reason")} />
      </Field>
      <SubmitButton className="danger">Cancelar dívida</SubmitButton>
    </form>
  );
}

export function AttachmentForm({ familyId, debtId }: { familyId: string; debtId: string }) {
  const [state, action] = useActionState(uploadAttachment, initial);
  return (
    <form action={action}>
      <input type="hidden" name="familyId" value={familyId} />
      <input type="hidden" name="debtId" value={debtId} />
      <FormMessage state={state} />
      <Field label="Anexar comprovante ou boleto" name="file" hint="PDF ou imagem, até 10 MB.">
        <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" {...a11y("file", undefined, true)} />
      </Field>
      <SubmitButton pending="Enviando…" className="secondary">Enviar anexo</SubmitButton>
    </form>
  );
}
