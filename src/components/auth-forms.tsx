"use client";
import Link from "next/link";
import { useActionState } from "react";
import { requestPasswordReset, signIn, signUp, updatePassword } from "@/lib/actions/auth";
import type { ActionState } from "@/lib/errors";
import { a11y, Field, FormMessage, SubmitButton } from "./form";

const initial: ActionState = {};

export function SignInForm({ next }: { next?: string }) {
  const [state, action] = useActionState(signIn, initial);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="E-mail" name="email" error={e.email}>
        <input type="email" autoComplete="email" required defaultValue={state.data?.email} key={state.data?.email} {...a11y("email", e.email)} />
      </Field>
      <Field label="Senha" name="password" error={e.password}>
        <input type="password" autoComplete="current-password" required {...a11y("password", e.password)} />
      </Field>
      <div className="actions">
        <SubmitButton pending="Entrando…">Entrar</SubmitButton>
        <Link href="/recuperar-senha">Esqueci minha senha</Link>
      </div>
    </form>
  );
}

export function SignUpForm({ next }: { next?: string }) {
  const [state, action] = useActionState(signUp, initial);
  const e = state.fieldErrors ?? {};
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action} noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Seu nome" name="fullName" error={e.fullName}>
        <input type="text" autoComplete="name" required defaultValue={state.data?.fullName} key={state.data?.fullName} {...a11y("fullName", e.fullName)} />
      </Field>
      <Field label="E-mail" name="email" error={e.email}>
        <input type="email" autoComplete="email" required defaultValue={state.data?.email} key={state.data?.email} {...a11y("email", e.email)} />
      </Field>
      <Field label="Senha" name="password" error={e.password} hint="Pelo menos 8 caracteres, com letras e números.">
        <input type="password" autoComplete="new-password" required minLength={8} {...a11y("password", e.password, true)} />
      </Field>
      <p className="small muted">
        Ao criar a conta você concorda com o uso dos seus dados descrito em <Link href="/privacidade">Privacidade</Link>.
      </p>
      <SubmitButton pending="Criando conta…">Criar conta</SubmitButton>
    </form>
  );
}

export function ResetRequestForm() {
  const [state, action] = useActionState(requestPasswordReset, initial);
  const e = state.fieldErrors ?? {};
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={action} noValidate>
      <FormMessage state={state} />
      <Field label="E-mail da conta" name="email" error={e.email}>
        <input type="email" autoComplete="email" required defaultValue={state.data?.email} key={state.data?.email} {...a11y("email", e.email)} />
      </Field>
      <SubmitButton pending="Enviando…">Enviar link</SubmitButton>
    </form>
  );
}

export function NewPasswordForm() {
  const [state, action] = useActionState(updatePassword, initial);
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate>
      <FormMessage state={state} />
      <Field label="Nova senha" name="password" error={e.password} hint="Pelo menos 8 caracteres, com letras e números.">
        <input type="password" autoComplete="new-password" required {...a11y("password", e.password, true)} />
      </Field>
      <Field label="Repita a nova senha" name="confirm" error={e.confirm}>
        <input type="password" autoComplete="new-password" required {...a11y("confirm", e.confirm)} />
      </Field>
      <SubmitButton pending="Salvando…">Salvar nova senha</SubmitButton>
    </form>
  );
}
