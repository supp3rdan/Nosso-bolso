import Link from "next/link";
import { SignInForm } from "@/components/auth-forms";
import { Notice } from "@/components/ui";

export const metadata = { title: "Entrar" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <>
      <h1>Entrar</h1>
      {sp.confirmado && <Notice kind="ok"><p>E-mail confirmado. Agora é só entrar.</p></Notice>}
      {sp.erro && <Notice kind="err"><p>O link expirou ou já foi usado. Entre com sua senha ou peça um novo link.</p></Notice>}
      <SignInForm next={sp.next} />
      <p className="section-rule small" style={{ marginTop: 20 }}>
        Ainda não tem conta? <Link href={sp.next ? `/cadastro?next=${encodeURIComponent(sp.next)}` : "/cadastro"}>Criar conta</Link>
      </p>
    </>
  );
}
