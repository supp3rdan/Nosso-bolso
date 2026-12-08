"use client";
import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/errors";

export function SubmitButton({ children, pending, className, name, value }: { children: ReactNode; pending?: string; className?: string; name?: string; value?: string }) {
  const { pending: isPending } = useFormStatus();
  return (
    <button type="submit" className={`btn ${className ?? ""}`} disabled={isPending} aria-disabled={isPending} name={name} value={value}>
      {isPending ? (pending ?? "Salvando…") : children}
    </button>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (!state.message) return null;
  return (
    <div className={`notice ${state.ok ? "ok" : "err"}`} role={state.ok ? "status" : "alert"}>
      <p>{state.message}</p>
    </div>
  );
}

export function Field({
  label,
  name,
  error,
  hint,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {children}
      {hint && <span className="hint" id={`${name}-hint`}>{hint}</span>}
      {error && <span className="error" id={`${name}-error`}>{error}</span>}
    </div>
  );
}

/** Props de acessibilidade para um input ligado à mensagem de erro/dica. */
export function a11y(name: string, error?: string, hint?: boolean) {
  const ids = [hint ? `${name}-hint` : "", error ? `${name}-error` : ""].filter(Boolean).join(" ");
  return { id: name, name, "aria-invalid": error ? true : undefined, "aria-describedby": ids || undefined };
}
