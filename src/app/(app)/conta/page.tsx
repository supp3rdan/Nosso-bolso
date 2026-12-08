import { DeleteAccountForm, PreferencesForm, ProfileForm } from "@/components/account-forms";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Minha conta" };

export default async function Page() {
  const { supabase, user, profile } = await requireUser();
  const { data: prefs } = await supabase.from("notification_preferences").select("*").eq("user_id", user.id).maybeSingle();
  return (
    <main id="conteudo" className="narrow stack">
      <h1>Minha conta</h1>
      <section className="panel" aria-labelledby="perfil">
        <h2 id="perfil">Perfil</h2>
        <p className="small muted">E-mail: {profile.email}</p>
        <ProfileForm fullName={profile.full_name} timezone={profile.timezone} />
      </section>
      <section className="panel" aria-labelledby="avisos">
        <h2 id="avisos">Avisos</h2>
        <PreferencesForm prefs={prefs ?? { due_soon: true, overdue: true, invitations: true, payments: true, email_enabled: false, days_before_due: 3 }} />
      </section>
      <section className="panel" aria-labelledby="dados">
        <h2 id="dados">Seus dados (LGPD)</h2>
        <p>Baixe uma cópia dos seus dados pessoais e dos lançamentos das famílias de que você participa.</p>
        <a className="btn secondary" href="/api/account/export">Baixar meus dados (JSON)</a>
        <div className="section-rule" style={{ marginTop: 24 }}>
          <h3>Excluir conta</h3>
          <p className="small">
            Seu nome e e-mail são apagados e você sai de todas as famílias. Os lançamentos financeiros continuam nas famílias, sem identificar você,
            para que as contas das outras pessoas não fiquem erradas. Se você for o único administrador, a pessoa mais antiga da família vira administradora.
            Não é possível desfazer.
          </p>
          <DeleteAccountForm />
        </div>
      </section>
    </main>
  );
}
