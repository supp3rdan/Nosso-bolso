import Link from "next/link";
import { RespondInviteForm } from "@/components/family-forms";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Convite" };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { supabase, profile } = await requireUser();
  const valid = /^[0-9a-f]{64}$/.test(token);
  const { data } = valid
    ? await supabase.rpc("get_invitation", { p_token: token }).maybeSingle<{
        family_name: string; invited_by_name: string; role: string; status: string; expired: boolean; email: string | null;
      }>()
    : { data: null };

  let problem: string | null = null;
  if (!data) problem = "Não encontramos este convite. Confira o link ou peça um novo a quem convidou você.";
  else if (data.status !== "pending") problem = "Este convite já foi usado ou cancelado.";
  else if (data.expired) problem = "Este convite expirou. Peça um novo link a quem convidou você.";
  else if (data.email && data.email !== profile.email) problem = `Este convite foi enviado para ${data.email}. Saia e entre com essa conta para aceitar.`;

  return (
    <main id="conteudo" className="narrow">
      <div className="panel">
        {problem || !data ? (
          <>
            <h1>Convite indisponível</h1>
            <p>{problem}</p>
            <Link href="/familias">Ir para suas famílias</Link>
          </>
        ) : (
          <>
            <h1>Entrar na família {data.family_name}?</h1>
            <p>
              {data.invited_by_name} convidou você como <strong>{data.role === "admin" ? "administrador" : "membro"}</strong>.
              Ao aceitar, você verá as dívidas e pagamentos desta família, e as outras pessoas verão seu nome nos lançamentos.
            </p>
            <RespondInviteForm token={token} />
          </>
        )}
      </div>
    </main>
  );
}
