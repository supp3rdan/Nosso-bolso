import Link from "next/link";

export const metadata = { title: "Privacidade" };

export default function Page() {
  return (
    <main id="conteudo" className="narrow">
      <p><Link href="/">← Início</Link></p>
      <h1>Privacidade e dados</h1>
      <h2>O que guardamos</h2>
      <p>Nome, e-mail, fuso horário e os registros financeiros que as famílias lançam (dívidas, parcelas, pagamentos e anexos).</p>
      <h2>Quem vê</h2>
      <p>Somente os membros de cada família veem os dados dela. O isolamento é aplicado no banco de dados (Row Level Security), não só na tela.</p>
      <h2>Sugestões automáticas</h2>
      <p>
        Categorias sugeridas, avisos de possíveis duplicatas e estimativas são calculados dentro do próprio aplicativo, apenas com os dados da sua família.
        Nenhum dado é enviado a serviços externos de inteligência artificial nem usado para treinar modelos. O administrador da família pode desligar as sugestões.
        As estimativas são aproximadas e não são aconselhamento financeiro.
      </p>
      <h2>Seus direitos (LGPD)</h2>
      <p>
        Em <Link href="/conta">Minha conta</Link> você pode exportar seus dados e excluir sua conta. Ao excluir, seus dados pessoais são anonimizados;
        os lançamentos financeiros da família permanecem (sem identificar você) para que as contas das outras pessoas continuem corretas.
      </p>
      <h2>Dinheiro</h2>
      <p>O aplicativo não movimenta dinheiro nem se conecta a bancos. Ele apenas registra o que a família informa.</p>
    </main>
  );
}
