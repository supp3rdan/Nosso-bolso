import Link from "next/link";
import { CreateFamilyForm } from "@/components/family-forms";
import { SubmitButton } from "@/components/form";
import { respondInviteById } from "@/lib/actions/families";
import { Notice } from "@/components/ui";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Suas famílias" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, user, profile } = await requireUser();
  const [{ data: memberships }, { data: invites }] = await Promise.all([
    supabase.from("family_members").select("role, families(id, name)").eq("user_id", user.id),
    supabase
      .from("family_invitations")
      .select("id, families(name), expires_at")
      .eq("status", "pending")
      .eq("email", profile.email ?? "")
      .gt("expires_at", new Date().toISOString()),
  ]);
  const families = (memberships ?? []).map((m) => ({ role: m.role, family: (Array.isArray(m.families) ? m.families[0] : m.families) as { id: string; name: string } }));

  return (
    <main id="conteudo" className="narrow stack">
      {sp.senha && <Notice kind="ok"><p>Senha alterada.</p></Notice>}
      {sp.convite === "recusado" && <Notice kind="info"><p>Convite recusado.</p></Notice>}
      {sp.erro && <Notice kind="err"><p>{sp.erro}</p></Notice>}
      <div>
        <h1>Olá, {profile.full_name.split(" ")[0]}</h1>
        <p className="muted">Escolha uma família ou crie uma nova.</p>
      </div>

      {(invites ?? []).length > 0 && (
        <section className="panel" aria-labelledby="convites">
          <h2 id="convites">Convites para você</h2>
          <ul className="list">
            {(invites ?? []).map((i) => {
              const f = (Array.isArray(i.families) ? i.families[0] : i.families) as { name: string } | null;
              return (
                <li key={i.id} style={{ flexWrap: "wrap" }}>
                  <span className="title">{f?.name ?? "Família"}</span>
                  <form action={respondInviteById} className="actions" style={{ marginTop: 0 }}>
                    <input type="hidden" name="invitationId" value={i.id} />
                    <SubmitButton name="decision" value="accept" className="small" pending="Entrando…">Aceitar</SubmitButton>
                    <button type="submit" name="decision" value="decline" className="btn small secondary">Recusar</button>
                  </form>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {families.length > 0 ? (
        <section aria-labelledby="minhas">
          <h2 id="minhas">Suas famílias</h2>
          <ul className="list">
            {families.map(({ family, role }) => (
              <li key={family.id}>
                <Link className="title" href={`/f/${family.id}`}>{family.name}</Link>
                <span className="meta">{role === "admin" ? "Administrador" : "Membro"}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="panel" aria-labelledby="nova">
        <h2 id="nova">{families.length ? "Criar outra família" : "Crie sua família"}</h2>
        {!families.length && <p className="muted">Você será o administrador e poderá convidar as outras pessoas em seguida.</p>}
        <CreateFamilyForm />
      </section>
    </main>
  );
}
