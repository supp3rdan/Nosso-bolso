import Link from "next/link";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-wrap">
      <main id="conteudo" className="auth-card">
        <Link href="/" className="brand"><span className="brand-mark" aria-hidden="true" />Finanças em Família</Link>
        <div className="panel">{children}</div>
      </main>
    </div>
  );
}
