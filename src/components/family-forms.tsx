"use client";
import { useActionState, useState } from "react";
import { createFamily, createInvite, respondInvite, updateFamilySettings } from "@/lib/actions/families";
import type { ActionState } from "@/lib/errors";
import { a11y, Field, FormMessage, SubmitButton } from "./form";

const initial: ActionState = {};

export function CreateFamilyForm() {
  const [state, action] = useActionState(createFamily, initial);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <FormMessage state={state} />
      <Field label="Nome da família" name="name" error={e.name} hint="Ex.: Família Souza, Casa da praia, Nós três.">
        <input type="text" required maxLength={80} defaultValue={state.data?.name} key={state.data?.name} {...a11y("name", e.name, true)} />
      </Field>
      <SubmitButton pending="Criando…">Criar família</SubmitButton>
    </form>
  );
}

export function InviteForm({ familyId }: { familyId: string }) {
  const [state, action] = useActionState(createInvite, initial);
  const [copied, setCopied] = useState(false);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <input type="hidden" name="familyId" value={familyId} />
      <FormMessage state={state} />
      {state.data?.link && (
        <div className="field">
          <label htmlFor="invite-link">Link do convite</label>
          <div className="inline">
            <input id="invite-link" readOnly value={state.data.link} onFocus={(ev) => ev.currentTarget.select()} />
            <button
              type="button"
              className="btn secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(state.data!.link);
                setCopied(true);
              }}
            >
              {copied ? "Copiado" : "Copiar link"}
            </button>
          </div>
        </div>
      )}
      <Field label="E-mail da pessoa (opcional)" name="email" error={e.email} hint="Sem e-mail, criamos um link que qualquer pessoa pode usar por 7 dias.">
        <input type="email" autoComplete="off" {...a11y("email", e.email, true)} />
      </Field>
      <Field label="Papel" name="role">
        <select id="role" name="role" defaultValue="member">
          <option value="member">Membro: registra dívidas e pagamentos</option>
          <option value="admin">Administrador: também convida, estorna e cancela</option>
        </select>
      </Field>
      <SubmitButton pending="Criando convite…">Criar convite</SubmitButton>
    </form>
  );
}

export function RespondInviteForm({ token }: { token: string }) {
  const [state, action] = useActionState(respondInvite, initial);
  return (
    <form action={action}>
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <div className="actions">
        <SubmitButton name="decision" value="accept" pending="Entrando…">Aceitar e entrar</SubmitButton>
        <button type="submit" name="decision" value="decline" className="btn secondary">Recusar</button>
      </div>
    </form>
  );
}

export function FamilySettingsForm({ familyId, name, insights }: { familyId: string; name: string; insights: boolean }) {
  const [state, action] = useActionState(updateFamilySettings, initial);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <input type="hidden" name="familyId" value={familyId} />
      <FormMessage state={state} />
      <Field label="Nome da família" name="name" error={e.name}>
        <input type="text" defaultValue={name} required maxLength={80} {...a11y("name", e.name)} />
      </Field>
      <label className="check">
        <input type="checkbox" name="insights" defaultChecked={insights} />
        <span>Sugestões automáticas (categoria, possíveis duplicatas, estimativas e alertas)</span>
      </label>
      <p className="hint">Calculadas só com os dados desta família, dentro do aplicativo. Nada é enviado a serviços externos.</p>
      <SubmitButton>Salvar</SubmitButton>
    </form>
  );
}
