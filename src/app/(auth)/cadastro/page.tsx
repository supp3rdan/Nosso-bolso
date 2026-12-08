import Link from "next/link";
import { SignUpForm } from "@/components/auth-forms";

export const metadata = { title: "Criar conta" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <>
      <h1>Criar conta</h1>
      <p className="muted">Depois de confirmar o e-mail, você cria sua família ou entra por um convite.</p>
      <SignUpForm next={next} />
      <p className="section-rule small" style={{ marginTop: 20 }}>
        Já tem conta? <Link href="/entrar">Entrar</Link>
      </p>
    </>
  );
}
