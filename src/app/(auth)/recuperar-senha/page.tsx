import Link from "next/link";
import { ResetRequestForm } from "@/components/auth-forms";

export const metadata = { title: "Recuperar senha" };

export default function Page() {
  return (
    <>
      <h1>Esqueci minha senha</h1>
      <p className="muted">Digite seu e-mail. Enviaremos um link para você criar uma nova senha.</p>
      <ResetRequestForm />
      <p className="small" style={{ marginTop: 16 }}><Link href="/entrar">Voltar para entrar</Link></p>
    </>
  );
}
