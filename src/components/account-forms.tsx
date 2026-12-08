"use client";
import { useActionState } from "react";
import { deleteAccount, updatePreferences, updateProfile } from "@/lib/actions/account";
import type { ActionState } from "@/lib/errors";
import { a11y, Field, FormMessage, SubmitButton } from "./form";

const initial: ActionState = {};
const ZONES = ["America/Sao_Paulo", "America/Bahia", "America/Fortaleza", "America/Recife", "America/Belem", "America/Manaus", "America/Cuiaba", "America/Campo_Grande", "America/Porto_Velho", "America/Boa_Vista", "America/Rio_Branco", "America/Noronha", "Europe/Lisbon", "UTC"];

export function ProfileForm({ fullName, timezone }: { fullName: string; timezone: string }) {
  const [state, action] = useActionState(updateProfile, initial);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <FormMessage state={state} />
      <Field label="Nome" name="fullName" error={e.fullName}>
        <input defaultValue={fullName} required maxLength={120} {...a11y("fullName", e.fullName)} />
      </Field>
      <Field label="Fuso horário" name="timezone" error={e.timezone} hint="Usado para decidir o que vence “hoje” e o que já está atrasado.">
        <select defaultValue={timezone} {...a11y("timezone", e.timezone, true)}>
          {(ZONES.includes(timezone) ? ZONES : [timezone, ...ZONES]).map((z) => <option key={z} value={z}>{z.replace("America/", "").replace("_", " ")}</option>)}
        </select>
      </Field>
      <SubmitButton>Salvar perfil</SubmitButton>
    </form>
  );
}

export function PreferencesForm({ prefs }: { prefs: { due_soon: boolean; overdue: boolean; invitations: boolean; payments: boolean; email_enabled: boolean; days_before_due: number } }) {
  const [state, action] = useActionState(updatePreferences, initial);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <FormMessage state={state} />
      <fieldset>
        <legend>Quero ser avisado sobre</legend>
        <label className="check"><input type="checkbox" name="due_soon" defaultChecked={prefs.due_soon} /> Vencimentos próximos</label>
        <label className="check"><input type="checkbox" name="overdue" defaultChecked={prefs.overdue} /> Parcelas atrasadas</label>
        <label className="check"><input type="checkbox" name="payments" defaultChecked={prefs.payments} /> Pagamentos registrados, confirmados ou contestados</label>
        <label className="check"><input type="checkbox" name="invitations" defaultChecked={prefs.invitations} /> Convites para famílias</label>
      </fieldset>
      <Field label="Avisar quantos dias antes do vencimento" name="days_before_due" error={e.days_before_due}>
        <input type="number" min={0} max={30} defaultValue={prefs.days_before_due} {...a11y("days_before_due", e.days_before_due)} style={{ maxWidth: 120 }} />
      </Field>
      <label className="check"><input type="checkbox" name="email_enabled" defaultChecked={prefs.email_enabled} /> Também receber por e-mail (quando o envio estiver configurado)</label>
      <SubmitButton>Salvar preferências</SubmitButton>
    </form>
  );
}

export function DeleteAccountForm() {
  const [state, action] = useActionState(deleteAccount, initial);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <FormMessage state={state} />
      <Field label="Para confirmar, digite EXCLUIR" name="confirm" error={e.confirm}>
        <input autoComplete="off" {...a11y("confirm", e.confirm)} style={{ maxWidth: 220 }} />
      </Field>
      <SubmitButton className="danger" pending="Excluindo…">Excluir minha conta</SubmitButton>
    </form>
  );
}
