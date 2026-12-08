import Link from "next/link";

export default function NotFound() {
  return (
    <main id="conteudo" className="narrow">
      <h1>Página não encontrada</h1>
      <p>O endereço pode estar errado, ou você não tem acesso a esta família.</p>
      <Link href="/familias" className="btn">Ir para suas famílias</Link>
    </main>
  );
}
