import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/lib/actions/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, profile, user } = await requireUser();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("read_at", null);
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/familias" className="brand"><span className="brand-mark" aria-hidden="true" />Finanças em Família</Link>
          <span className="spacer" />
          <Link href="/notificacoes">
            Avisos{count ? <> <span className="badge s-overdue" aria-label={`${count} não lidos`}>{count}</span></> : null}
          </Link>
          <Link href="/conta">{profile.full_name.split(" ")[0]}</Link>
          <form action={signOut}>
            <button className="btn link" type="submit">Sair</button>
          </form>
        </div>
      </header>
      {children}
    </>
  );
}
