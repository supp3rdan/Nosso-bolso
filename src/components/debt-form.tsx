"use client";
import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { createDebt, suggestCategoryAction } from "@/lib/actions/debts";
import { CATEGORIES } from "@/lib/domain/categories";
import { formatDateBR } from "@/lib/domain/dates";
import { buildDebt } from "@/lib/domain/debt-payload";
import { PERIODICITY_LABELS, type Periodicity } from "@/lib/domain/installments";
import { formatBRL, parseBRL } from "@/lib/domain/money";
import { SPLIT_METHOD_LABELS, type SplitMethod } from "@/lib/domain/split";
import type { ActionState } from "@/lib/errors";
import type { CategorySuggestion } from "@/lib/insights/categorize";
import { a11y, Field, FormMessage, SubmitButton } from "./form";

interface Props {
  familyId: string;
  members: { userId: string; name: string }[];
  currentUserId: string;
  today: string;
  insightsEnabled: boolean;
}

const initial: ActionState = {};

export function DebtForm({ familyId, members, currentUserId, today, insightsEnabled }: Props) {
  const [state, action] = useActionState(createDebt, initial);
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("outros");
  const [principal, setPrincipal] = useState("");
  const [charges, setCharges] = useState("");
  const [creditor, setCreditor] = useState("");
  const [notes, setNotes] = useState("");
  const [responsible, setResponsible] = useState(currentUserId);
  const [creditorType, setCreditorType] = useState<"external" | "member">("external");
  const others = members.filter((m) => m.userId !== currentUserId);
  const [creditorUser, setCreditorUser] = useState(others[0]?.userId ?? currentUserId);
  const memberCreditor = creditorType === "member" ? creditorUser : "";
  const [participants, setParticipants] = useState<string[]>([currentUserId]);
  const [method, setMethod] = useState<SplitMethod>("equal");
  const [shares, setShares] = useState<Record<string, string>>({});
  const [percents, setPercents] = useState<Record<string, string>>({});
  const [count, setCount] = useState("1");
  const [periodicity, setPeriodicity] = useState<Periodicity>("monthly");
  const [firstDue, setFirstDue] = useState(today);
  const [suggestion, setSuggestion] = useState<CategorySuggestion | null>(null);
  const [, startTransition] = useTransition();
  const e = state.fieldErrors ?? {};
  const names = useMemo(() => Object.fromEntries(members.map((m) => [m.userId, m.name])), [members]);

  // Sugestão de categoria (opcional). Se o serviço falhar, o formulário segue normal.
  useEffect(() => {
    if (!insightsEnabled || description.trim().length < 3) {
      setSuggestion(null);
      return;
    }
    const t = setTimeout(() => {
      startTransition(async () => {
        try {
          setSuggestion(await suggestCategoryAction(familyId, description));
        } catch {
          setSuggestion(null);
        }
      });
    }, 500);
    return () => clearTimeout(t);
  }, [description, familyId, insightsEnabled]);

  const preview = useMemo(() => {
    const p = parseBRL(principal);
    const c = charges.trim() ? parseBRL(charges) : 0;
    if (p === null || p <= 0) return { error: "Digite o valor para ver a divisão." };
    if (c === null || c < 0) return { error: "Juros e encargos: digite um valor como 25,00 ou deixe em branco." };
    try {
      const ordered = members.map((m) => m.userId).filter((id) => participants.includes(id) && id !== memberCreditor);
      return {
        built: buildDebt(
          {
            familyId, description, category, principal: p, charges: c, creditor, creditorUserId: memberCreditor,
            responsibleUserId: memberCreditor || responsible,
            participants: ordered, splitMethod: method, installmentCount: Number(count) || 0, periodicity,
            firstDueDate: firstDue, notes, shares, percents,
          },
          names,
        ),
      };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }, [principal, charges, participants, method, shares, percents, count, periodicity, firstDue, members, names, familyId, description, category, creditor, responsible, notes, memberCreditor]);

  const toggle = (id: string) =>
    setParticipants((ps) => (ps.includes(id) ? ps.filter((x) => x !== id) : [...ps, id]));

  return (
    <form action={action} noValidate>
      <input type="hidden" name="familyId" value={familyId} />
      <FormMessage state={state.duplicates ? {} : state} />

      {state.duplicates && (
        <div className="notice warn" role="alert">
          <p><strong>{state.message}</strong></p>
          <ul>
            {state.duplicates.map((d) => (
              <li key={d.id}>
                <a href={`/f/${familyId}/dividas/${d.id}`} target="_blank" rel="noreferrer">{d.description}</a>: {d.reasons.join(", ")}
              </li>
            ))}
          </ul>
          <div className="actions">
            <SubmitButton name="confirmDuplicate" value="1" className="secondary">Não é repetida, salvar mesmo assim</SubmitButton>
          </div>
        </div>
      )}

      <section className="panel" aria-labelledby="sec-basico" style={{ marginBottom: 16 }}>
        <h2 id="sec-basico">O que é</h2>
        <Field label="Descrição" name="description" error={e.description}>
          <input type="text" maxLength={140} required value={description} onChange={(ev) => setDescription(ev.target.value)} {...a11y("description", e.description)} placeholder="Ex.: Conta de luz de março" />
        </Field>
        <Field label="Categoria" name="category" error={e.category}>
          <select value={category} onChange={(ev) => setCategory(ev.target.value)} {...a11y("category", e.category)}>
            {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        {suggestion && suggestion.category !== category && (
          <p className="small" role="status">
            Sugestão: <strong>{suggestion.label}</strong>. <span className="muted">{suggestion.reason}</span>{" "}
            <button type="button" className="btn link" onClick={() => setCategory(suggestion.category)}>Usar sugestão</button>
          </p>
        )}
        <div className="inline">
          <Field label="Valor (R$)" name="principal" error={e.principal}>
            <input inputMode="decimal" className="money-input" required value={principal} onChange={(ev) => setPrincipal(ev.target.value)} placeholder="0,00" {...a11y("principal", e.principal)} />
          </Field>
          <Field label="Juros, multas ou encargos (R$)" name="charges" error={e.charges} hint="Opcional. Somado ao valor.">
            <input inputMode="decimal" className="money-input" value={charges} onChange={(ev) => setCharges(ev.target.value)} placeholder="0,00" {...a11y("charges", e.charges, true)} />
          </Field>
        </div>
        <fieldset>
          <legend>Para quem se deve</legend>
          <label className="check">
            <input type="radio" name="creditorType" value="external" checked={creditorType === "external"} onChange={() => setCreditorType("external")} />
            <span>Alguém de fora da família (banco, loja, aluguel...)</span>
          </label>
          <label className="check">
            <input type="radio" name="creditorType" value="member" checked={creditorType === "member"} onChange={() => setCreditorType("member")} disabled={members.length < 2} />
            <span>Um membro da família{members.length < 2 ? " (convide alguém primeiro)" : ""}</span>
          </label>
        </fieldset>
        {creditorType === "member" ? (
          <>
            <Field label="Quem recebe" name="creditorUserId" error={e.creditorUserId} hint="Essa pessoa recebe os pagamentos e confirma quando chegarem.">
              <select value={creditorUser} onChange={(ev) => setCreditorUser(ev.target.value)} {...a11y("creditorUserId", e.creditorUserId)}>
                {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}{m.userId === currentUserId ? " (você)" : ""}</option>)}
              </select>
            </Field>
            <input type="hidden" name="responsibleUserId" value={creditorUser} />
          </>
        ) : (
          <>
            <Field label="Credor (opcional)" name="creditor" hint="Para quem se deve: banco, loja, pessoa de fora.">
              <input type="text" maxLength={120} value={creditor} onChange={(ev) => setCreditor(ev.target.value)} {...a11y("creditor", undefined, true)} />
            </Field>
            <Field label="Quem faz o pagamento ao credor" name="responsibleUserId" error={e.responsibleUserId}>
              <select value={responsible} onChange={(ev) => setResponsible(ev.target.value)} {...a11y("responsibleUserId", e.responsibleUserId)}>
                {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
              </select>
            </Field>
          </>
        )}
      </section>

      <section className="panel" aria-labelledby="sec-divisao" style={{ marginBottom: 16 }}>
        <h2 id="sec-divisao">Como dividir</h2>
        <fieldset>
          <legend>{creditorType === "member" ? "Quem deve" : "Quem participa"}</legend>
          {members.filter((m) => m.userId !== memberCreditor).map((m) => (
            <label key={m.userId} className="check">
              <input type="checkbox" name="participants" value={m.userId} checked={participants.includes(m.userId)} onChange={() => toggle(m.userId)} />
              <span>{m.name}{m.userId === currentUserId ? " (você)" : ""}</span>
            </label>
          ))}
          <p className="hint">
            {creditorType === "member"
              ? "Só quem deve e quem recebe veem esta dívida. Os demais membros da família não a veem."
              : "Só quem participa e quem faz o pagamento ao credor veem esta dívida. Os demais membros da família não a veem."}
          </p>
          {e.participants && <p className="error">{e.participants}</p>}
        </fieldset>
        <fieldset>
          <legend>Forma de divisão</legend>
          <div className="segmented">
            {(Object.keys(SPLIT_METHOD_LABELS) as SplitMethod[]).map((k) => (
              <label key={k}>
                <input type="radio" name="splitMethod" value={k} checked={method === k} onChange={() => setMethod(k)} />
                {SPLIT_METHOD_LABELS[k]}
              </label>
            ))}
          </div>
        </fieldset>
        {method !== "equal" && (
          <div className="inline">
            {members.filter((m) => participants.includes(m.userId) && m.userId !== memberCreditor).map((m) =>
              method === "amount" ? (
                <Field key={m.userId} label={`${m.name} (R$)`} name={`share_${m.userId}`}>
                  <input inputMode="decimal" className="money-input" id={`share_${m.userId}`} name={`share_${m.userId}`} value={shares[m.userId] ?? ""} onChange={(ev) => setShares({ ...shares, [m.userId]: ev.target.value })} placeholder="0,00" />
                </Field>
              ) : (
                <Field key={m.userId} label={`${m.name} (%)`} name={`percent_${m.userId}`}>
                  <input inputMode="decimal" className="money-input" id={`percent_${m.userId}`} name={`percent_${m.userId}`} value={percents[m.userId] ?? ""} onChange={(ev) => setPercents({ ...percents, [m.userId]: ev.target.value })} placeholder="50" />
                </Field>
              ),
            )}
          </div>
        )}
        {e.split && <p className="error" role="alert">{e.split}</p>}
      </section>

      <section className="panel" aria-labelledby="sec-parcelas" style={{ marginBottom: 16 }}>
        <h2 id="sec-parcelas">Parcelas</h2>
        <div className="inline">
          <Field label="Periodicidade" name="periodicity">
            <select id="periodicity" name="periodicity" value={periodicity} onChange={(ev) => setPeriodicity(ev.target.value as Periodicity)}>
              {Object.entries(PERIODICITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          {periodicity !== "once" && (
            <Field label="Número de parcelas" name="installmentCount" error={e.installmentCount}>
              <input type="number" min={1} max={360} value={count} onChange={(ev) => setCount(ev.target.value)} {...a11y("installmentCount", e.installmentCount)} />
            </Field>
          )}
          <Field label={periodicity === "once" ? "Vencimento" : "Primeiro vencimento"} name="firstDueDate" error={e.firstDueDate}>
            <input type="date" required value={firstDue} onChange={(ev) => setFirstDue(ev.target.value)} {...a11y("firstDueDate", e.firstDueDate)} />
          </Field>
        </div>
        <Field label="Observações (opcional)" name="notes">
          <textarea maxLength={2000} value={notes} onChange={(ev) => setNotes(ev.target.value)} {...a11y("notes")} />
        </Field>
      </section>

      <section className="preview" aria-labelledby="sec-previa" aria-live="polite" style={{ marginBottom: 16 }}>
        <h2 id="sec-previa">Confira antes de salvar</h2>
        {"error" in preview ? (
          <p className="muted">{preview.error}</p>
        ) : (
          <>
            <p className="formula">{preview.built.formula}</p>
            {preview.built.split.explanation.map((line, i) => <p key={i} className="formula">{line}</p>)}
            <div className="table-wrap">
              <table>
                <thead><tr><th>Pessoa</th><th className="r">Parte</th><th className="r">Por parcela (aprox.)</th></tr></thead>
                <tbody>
                  {preview.built.split.shares.map((s) => (
                    <tr key={s.userId}>
                      <td>{names[s.userId]}</td>
                      <td className="r money">{formatBRL(s.shareCents)}</td>
                      <td className="r money">{formatBRL(Math.round(s.shareCents / preview.built.installments.length))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="formula" style={{ marginTop: 12 }}>{preview.built.installmentsText}</p>
            <p className="small muted">
              {preview.built.installments.slice(0, 4).map((i) => `${i.number}ª ${formatDateBR(i.dueDate)}`).join(" · ")}
              {preview.built.installments.length > 4 ? ` · … · ${preview.built.installments.length}ª ${formatDateBR(preview.built.installments.at(-1)!.dueDate)}` : ""}
            </p>
          </>
        )}
      </section>

      <div className="actions">
        <SubmitButton pending="Salvando…">Salvar dívida</SubmitButton>
        <a href={`/f/${familyId}/dividas`} className="btn secondary">Cancelar</a>
      </div>
    </form>
  );
}
