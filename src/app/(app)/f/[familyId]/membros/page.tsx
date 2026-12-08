import { FamilySettingsForm, InviteForm } from "@/components/family-forms";
import { Notice } from "@/components/ui";
import { SubmitButton } from "@/components/form";
import { removeMember, revokeInvite, setMemberRole } from "@/lib/actions/families";
import { requireFamily } from "@/lib/auth";
import { loadMembers } from "@/lib/data/family";
import { formatDateTimeBR } from "@/lib/audit";

export const metadata = { title: "Membros" };

export default async function Page({ params, searchParams }: { params: Promise<{ familyId: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { familyId } = await params;
  const sp = await searchParams;
  const { supabase, family, user, isAdmin, profile } = await requireFamily(familyId);
  const members = await loadMembers(supabase, family.id);
  const { data: invites } = isAdmin
    ? await supabase
        .from("family_invitations")
        .select("id, email, role, expires_at, created_at")
        .eq("family_id", family.id)
        .eq("status", "pending")
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
    : { data: [] };

  return (
    <div className="stack">
      <h1>Membros</h1>
      {sp.erro && <Notice kind="err"><p>{sp.erro}</p></Notice>}
      <section className="panel" aria-labelledby="pessoas">
        <h2 id="pessoas">Pessoas da família</h2>
        <ul className="list">
          {members.map((m) => (
            <li key={m.userId} style={{ flexWrap: "wrap" }}>
              <div className="row-main">
                <span className="title">{m.name}{m.userId === user.id ? " (você)" : ""}</span>
                <div className="meta">{m.role === "admin" ? "Administrador" : "Membro"}{m.email ? ` · ${m.email}` : ""}</div>
              </div>
              <div className="actions" style={{ marginTop: 0 }}>
                {isAdmin && m.userId !== user.id && (
                  <form action={setMemberRole}>
                    <input type="hidden" name="familyId" value={family.id} />
                    <input type="hidden" name="userId" value={m.userId} />
                    <input type="hidden" name="role" value={m.role === "admin" ? "member" : "admin"} />
                    <SubmitButton className="small secondary">{m.role === "admin" ? "Tornar membro" : "Tornar administrador"}</SubmitButton>
                  </form>
                )}
                {(isAdmin || m.userId === user.id) && (
                  <form action={removeMember}>
                    <input type="hidden" name="familyId" value={family.id} />
                    <input type="hidden" name="userId" value={m.userId} />
                    <SubmitButton className="small secondary" pending="Removendo…">{m.userId === user.id ? "Sair da família" : "Remover"}</SubmitButton>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
        <p className="small muted">Quem sai da família continua aparecendo no histórico dos lançamentos já feitos.</p>
      </section>

      {isAdmin ? (
        <div className="grid-2">
          <section className="panel" aria-labelledby="convidar">
            <h2 id="convidar">Convidar alguém</h2>
            <InviteForm familyId={family.id} />
            {(invites ?? []).length > 0 && (
              <>
                <h3 style={{ marginTop: 24 }}>Convites pendentes</h3>
                <ul className="list">
                  {(invites ?? []).map((i) => (
                    <li key={i.id}>
                      <div className="row-main">
                        <span>{i.email ?? "Link aberto"}</span>
                        <div className="meta">expira em {formatDateTimeBR(i.expires_at, profile.timezone)}</div>
                      </div>
                      <form action={revokeInvite}>
                        <input type="hidden" name="familyId" value={family.id} />
                        <input type="hidden" name="invitationId" value={i.id} />
                        <SubmitButton className="small secondary">Cancelar convite</SubmitButton>
                      </form>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section className="panel" aria-labelledby="config">
            <h2 id="config">Configurações da família</h2>
            <FamilySettingsForm familyId={family.id} name={family.name} insights={family.insights_enabled} />
          </section>
        </div>
      ) : (
        <p className="muted">Para convidar alguém, peça a um administrador da família.</p>
      )}
    </div>
  );
}
