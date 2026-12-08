import Link from "next/link";
import { SubmitButton } from "@/components/form";
import { Empty } from "@/components/ui";
import { markAllNotificationsRead } from "@/lib/actions/account";
import { formatDateTimeBR } from "@/lib/audit";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Avisos" };

export default async function Page() {
  const { supabase, user, profile } = await requireUser();
  const { data } = await supabase
    .from("notifications")
    .select("id, kind, title, body, link, read_at, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  const items = data ?? [];
  const unread = items.some((n) => !n.read_at);
  return (
    <main id="conteudo" className="narrow stack">
      <div className="page-head">
        <h1>Avisos</h1>
        {unread && (
          <form action={markAllNotificationsRead}>
            <SubmitButton className="secondary small">Marcar todos como lidos</SubmitButton>
          </form>
        )}
      </div>
      {items.length === 0 ? (
        <Empty title="Nenhum aviso">Avisamos aqui sobre vencimentos, atrasos, pagamentos e convites. <Link href="/conta">Escolher o que avisar</Link></Empty>
      ) : (
        <ul className="list panel">
          {items.map((n) => (
            <li key={n.id} style={{ display: "block" }}>
              <div>
                {!n.read_at && <span className="badge s-registered" style={{ marginRight: 8 }}>Novo</span>}
                <strong>{n.title}</strong>
              </div>
              <div>{n.body} {n.link && <Link href={n.link}>Abrir</Link>}</div>
              <div className="meta">{formatDateTimeBR(n.created_at, profile.timezone)}</div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
