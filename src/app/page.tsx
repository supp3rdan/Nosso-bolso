import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";

export default async function Home({ searchParams }: { searchParams: Promise<{ conta?: string }> }) {
  const sp = await searchParams;
  let user = null;
  try {
    user = (await getSession()).user;
  } catch {
    // Sem Supabase configurado: mostra a página inicial mesmo assim.
  }
  if (user) redirect("/familias");
  return (
    <main id="conteudo" style={{ maxWidth: 760, paddingTop: 64 }}>
      <p className="brand" style={{ marginBottom: 40 }}><span className="brand-mark" aria-hidden="true" />Finanças em Família</p>
      {sp.conta === "excluida" && <div className="notice ok" role="status"><p>Sua conta foi excluída. Seus dados pessoais foram anonimizados.</p></div>}
      <h1 style={{ fontSize: "clamp(2rem, 1.4rem + 3vw, 3.25rem)", maxWidth: "18ch" }}>
        Quem paga o quê, até quando, e quanto ainda falta.
      </h1>
      <p style={{ fontSize: "1.15rem" }} className="muted">
        Registre as dívidas da casa, divida entre as pessoas, acompanhe parcelas e pagamentos. Todo mundo vê a mesma conta, com cada centavo explicado.
      </p>
      <div className="actions" style={{ marginTop: 24 }}>
        <Link href="/cadastro" className="btn">Criar conta grátis</Link>
        <Link href="/entrar" className="btn secondary">Já tenho conta</Link>
      </div>
      <ul className="list" style={{ marginTop: 48 }}>
        <li><span><strong>Divisão transparente.</strong> <span className="muted">Partes iguais, por valor ou por percentual, mostrando a conta feita.</span></span></li>
        <li><span><strong>Parcelas e lembretes.</strong> <span className="muted">Vencimentos gerados automaticamente e avisos antes de atrasar.</span></span></li>
        <li><span><strong>Histórico que não some.</strong> <span className="muted">Pagamentos podem ser confirmados ou contestados, e tudo fica registrado.</span></span></li>
      </ul>
      <p className="small muted" style={{ marginTop: 32 }}><Link href="/privacidade">Privacidade e dados (LGPD)</Link></p>
    </main>
  );
}
