# Finanças em Família

App web para famílias organizarem dívidas compartilhadas, parcelas e pagamentos, com a divisão explicada até o centavo. Next.js + Supabase + RLS.

Mostra quem deve quanto, até quando e quanto ainda falta. Interface em português do Brasil, valores em reais (R$) e datas no fuso horário de cada pessoa.

## Demonstração

🔗 **Versão online:** [nosso-bolso-f55l.vercel.app](https://nosso-bolso-f55l.vercel.app) (exige criar uma conta)

| Painel familiar | Detalhe da dívida |
|---|---|
| ![Painel familiar com saldo restante, valores pagos, pendentes e atrasados, e a lista de parcelas atrasadas](docs/screenshots/painel.png) | ![Detalhe de uma dívida dividida em partes iguais, com quanto cada pessoa já pagou e quanto falta](docs/screenshots/divida.png) |

Para ver o app com dados fictícios, rode-o localmente com o `supabase/seed.sql` (veja a seção de instalação) e entre com `ana.exemplo@exemplo.com` / `Exemplo123`. O seed é só para desenvolvimento: não rode em produção.

<sub>Prints do app rodando localmente com os dados fictícios do seed.</sub>

- Cadastro com confirmação de e-mail, login, logout e recuperação de senha
- Famílias com administradores e membros; convites por e-mail ou link seguro; uma pessoa pode estar em várias famílias
- Dívidas com categoria, credor, responsável, participantes, divisão **igualitária, por valor ou por percentual**, juros/encargos, parcelas (única, semanal, quinzenal, mensal, anual), observações e anexos
- Prévia da divisão e das parcelas **antes de salvar**, mostrando a conta feita (e para quem foi o centavo que sobrou)
- Pagamentos totais ou parciais; confirmação, contestação e estorno com permissões; saldos e situação (pendente, parcialmente paga, paga, atrasada, cancelada) sempre atualizados
- Painel familiar, relatórios com filtros, gráfico mensal acessível (com tabela), exportação CSV/JSON
- Avisos de vencimento, atraso, pagamentos e convites (no app e, opcionalmente, por e-mail), com preferências por pessoa
- Histórico de auditoria imutável; nada financeiro é apagado
- Sugestões inteligentes opcionais e explicáveis (categoria, duplicatas, estimativa do próximo mês, alertas)
- LGPD: exportação dos dados e exclusão de conta

> Documentos complementares: [modelo de dados](docs/BANCO.md) · [API](docs/API.md) · [segurança e RLS](docs/SEGURANCA.md)

---

## 1. Tecnologias e por quê

| Camada | Escolha | Motivo |
|---|---|---|
| Frontend + servidor | **Next.js 16** (App Router, Server Components, Server Actions) + **React 19** + TypeScript | Um só projeto para páginas e backend, renderização no servidor (rápido no celular), deploy nativo na Vercel |
| Banco, Auth, Storage | **Supabase** (PostgreSQL 15+, Supabase Auth, Storage, RLS) | Postgres relacional com transações e restrições; autenticação pronta (confirmação, recuperação); RLS para isolar famílias no próprio banco |
| Sessão no Next | `@supabase/ssr` | Cookies HTTP-only, renovação no `proxy.ts` |
| Validação | **Zod 4** | Mesmas regras no servidor para todo formulário |
| Testes | **Vitest** + **PGlite** (Postgres em WebAssembly) | Roda as **migrações reais** e testa RLS e RPCs sem Docker, inclusive no GitHub Actions |
| Estilo | CSS próprio com tokens (sem framework) | Leve, acessível, modo escuro, poucas dependências |
| Hospedagem | **GitHub** + **Vercel** (+ Vercel Cron) | Deploy automático a cada push, previews por pull request, cron diário para avisos |

## 2. Estrutura do projeto

```
src/
  app/                         Rotas (App Router)
    (auth)/                    entrar, cadastro, recuperar-senha, redefinir-senha
    (app)/                     área logada: familias, conta, notificacoes, convite/[token]
      f/[familyId]/            painel, dividas (lista, nova, [debtId]), membros, relatorios, historico
    api/                       export, account/export, cron/notifications, health
    auth/confirm/              destino dos links de e-mail do Supabase
  components/                  UI (formulários, gráfico, badges, filtros)
  lib/
    domain/                    REGRAS PURAS: dinheiro, datas, divisão, parcelas, situação, montagem da dívida
    insights/                  recursos inteligentes (categorização, duplicatas, estimativa, alertas)
    actions/                   Server Actions (backend)
    data/                      leitura e agregações para painel/relatórios
    supabase/                  clientes (sessão do usuário / chave de serviço)
    auth.ts validation.ts errors.ts audit.ts csv.ts email.ts env.ts
  proxy.ts                     sessão + proteção de rotas
supabase/
  migrations/                  esquema, segurança (RLS), RPCs, storage
  seed.sql                     DADOS FICTÍCIOS de demonstração
  templates/                   e-mails de confirmação/recuperação em português
  config.toml                  Supabase CLI local
tests/
  unit/                        dinheiro, divisão, parcelas, situação, montagem, inteligência
  db/                          fluxo completo, isolamento/permissões, seed (Postgres embutido)
docs/                          BANCO.md, API.md, SEGURANCA.md
.github/workflows/ci.yml       tipos + testes + build a cada push/PR
vercel.json                    cron diário dos avisos
```

Separação: `lib/domain` não sabe nada de banco nem de React (é testado isoladamente e reaproveitado na prévia do navegador e no servidor); `lib/actions` e `lib/data` são o backend; `supabase/migrations` é a camada de dados com as regras que não podem ser burladas.

## 3. Rodar localmente

Pré-requisitos: Node.js 20+ e uma conta gratuita no [Supabase](https://supabase.com) (ou o [Supabase CLI](https://supabase.com/docs/guides/local-development) com Docker).

```bash
npm install
cp .env.example .env.local      # preencha com os dados do seu projeto Supabase
npm run dev                     # http://localhost:3000
```

### 3.1 Opção A — projeto Supabase na nuvem (mais simples)

1. Crie um projeto em supabase.com (região São Paulo, se possível).
2. **Aplique as migrações**, por um destes caminhos:
   - Supabase CLI: `npx supabase login`, `npx supabase link --project-ref SEU_REF`, `npx supabase db push`
   - ou cole, em ordem, cada arquivo de `supabase/migrations/` (são 5) no **SQL Editor** do painel.
3. (Opcional, só em desenvolvimento) rode `supabase/seed.sql` no SQL Editor para criar a família de exemplo. **Não rode em produção.**
4. **Authentication → URL Configuration**: *Site URL* = `http://localhost:3000`; em *Redirect URLs* adicione `http://localhost:3000/auth/confirm`.
5. **Authentication → Email Templates**: em *Confirm signup* e *Reset password*, cole o conteúdo de `supabase/templates/confirmacao.html` e `recuperacao.html` (ficam em português e usam o fluxo `token_hash`, que funciona mesmo se o link for aberto em outro navegador).
6. **Project Settings → API**: copie *Project URL*, a chave *anon/publishable* e a *service_role/secret* para o `.env.local`.

### 3.2 Opção B — Supabase local (Docker)

```bash
npx supabase start          # sobe Postgres, Auth, Storage e o Inbucket (caixa de e-mail de teste)
npx supabase db reset       # aplica migrations + seed.sql
```

Use as URLs/chaves que o comando imprime no `.env.local`. Os e-mails de confirmação aparecem no Inbucket (`http://localhost:54324`).

**Logins de exemplo (só com o seed):** `ana.exemplo@exemplo.com`, `bruno.exemplo@exemplo.com`, `carla.exemplo@exemplo.com` — senha `Exemplo123`. Todos os dados do seed são fictícios e marcados com "(exemplo)".

## 4. Testes

```bash
npm test            # tudo (100 testes)
npm run test:unit   # regras de dinheiro, divisão, parcelas, situação, inteligência
npm run test:db     # banco: fluxo completo, RLS/permissões, seed — sem Docker
npm run lint        # checagem de tipos
```

Os testes de banco carregam as migrações de `supabase/migrations` num PostgreSQL embutido (PGlite), recriam o mínimo do Supabase (`auth.users`, `auth.uid()`, papéis `anon/authenticated/service_role`) e executam como cada usuário, com RLS ativo. Cobrem:

- **Autenticação/cadastro**: perfil e preferências criados no cadastro; visitante sem login não acessa nada.
- **Permissões**: tentativas de ler/escrever dados de outra família; membro comum tentando agir como admin; escrita direta bloqueada; família sem admin; cron só com chave de serviço.
- **Divisão e parcelas**: igualitária com centavo que sobra, percentual com maior resto, por valor, valores grandes, meses com 28/29/30/31 dias, ano bissexto, semanal/quinzenal/anual.
- **Pagamentos parciais, saldos e vencimentos**: quitação em ordem, atraso no dia seguinte ao vencimento, fuso horário, contestação/estorno fora do saldo, pagamento acima do saldo recusado.
- **Fluxo completo**: cadastro → família → convite por e-mail e por link → aceite/recusa → dívida dividida e parcelada → pagamento parcial → saldos → confirmação → contestação → estorno → avisos sem duplicar → auditoria → edição da divisão → cancelamento.

O GitHub Actions (`.github/workflows/ci.yml`) roda tipos, testes e build em todo push e pull request.

## 5. Publicar: GitHub + Vercel

### 5.1 GitHub

```bash
git init
git add .
git commit -m "Finanças em Família: versão inicial"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/financas-em-familia.git
git push -u origin main
```

Confira antes que nenhum `.env*` (exceto `.env.example`) entrou no commit: `git ls-files | grep env`.

### 5.2 Vercel

1. Em vercel.com → **Add New → Project**, importe o repositório do GitHub. O framework (Next.js) é detectado; não mude comandos de build.
2. Em **Settings → Environment Variables**, cadastre:

| Variável | Production | Preview/Development | Observação |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | projeto de produção | projeto de desenvolvimento | pública |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | idem | idem | pública (protegida pelo RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | idem | idem | **secreta**; marque como *Sensitive* |
| `NEXT_PUBLIC_SITE_URL` | `https://seu-dominio` | opcional | domínio dos links de convite e e-mails; se faltar (ou for `localhost`), o site usa o endereço pelo qual está sendo acessado |
| `CRON_SECRET` | valor aleatório (`openssl rand -hex 32`) | — | a Vercel envia no cron |
| `RESEND_API_KEY`, `EMAIL_FROM` | opcional | opcional | e-mails de convite/aviso |

3. **Deploy**. A partir daí, cada push na `main` publica em produção e cada pull request ganha uma URL de preview.
4. No Supabase **de produção**, ajuste *Site URL* para o domínio da Vercel e adicione `https://seu-dominio/auth/confirm` (e, se quiser previews, `https://*-seu-time.vercel.app/auth/confirm`) em *Redirect URLs*.
5. O `vercel.json` agenda `GET /api/cron/notifications` diariamente às 11h UTC (8h em Brasília). No plano Hobby a Vercel aceita 1 execução diária.

**Ambientes recomendados:** dois projetos Supabase (desenvolvimento e produção). Aplique as migrações nos dois (`supabase link` + `supabase db push` em cada um) e só rode o `seed.sql` no de desenvolvimento.

**Obrigatório em produção:** configure um SMTP próprio para os e-mails do Supabase Auth em **Authentication → Emails → SMTP Settings** (ex.: Resend: host `smtp.resend.com`, porta `465`, usuário `resend`, senha = sua API key). O SMTP padrão envia só ~2 e-mails por hora para o projeto inteiro; acima disso o cadastro falha com "muitas tentativas". Depois, aumente o limite em **Authentication → Rate Limits**.

## 6. Inteligência (machine learning) — o que existe e os limites

Tudo roda **dentro do servidor do app**, só com os dados da própria família, sem serviços externos e sem treinar modelos de terceiros. Se qualquer cálculo falhar, ele é ignorado (`safeInsight`) e o app segue normal. O administrador pode desligar tudo em *Membros → Configurações da família*.

| Recurso | Como funciona | Transparência |
|---|---|---|
| Sugestão de categoria | Naive Bayes treinado na hora com o histórico da família + um dicionário inicial | Mostra o motivo ("parecida com 'Luz de março'") e só aplica se a pessoa clicar em *Usar sugestão* |
| Possíveis duplicatas | Valor igual/próximo + datas próximas + semelhança de texto (Jaccard) | Avisa e lista os motivos; a pessoa decide salvar mesmo assim |
| Estimativa do próximo mês | Separa o **agendado** (certo) do **estimado** (mediana dos últimos meses, com faixa mín–máx) | Marcado como "Estimado", exige 3+ meses de histórico, aviso de que não é garantia |
| Alertas de gastos | Mês atual acima de média + 2 desvios-padrão (e +50% e +R$ 50) | Explica a base de cálculo; linguagem neutra |
| Padrão de atraso | Por **dívida**, nunca por pessoa: 3 das últimas 4 parcelas pagas após o vencimento | Sugere mudar o vencimento ou antecipar lembretes |
| Ordem sugerida de pagamento | Atrasadas primeiro, depois por vencimento; destaca dívidas com juros | Não movimenta dinheiro nem altera dívidas |

Nenhuma sugestão é aconselhamento financeiro profissional (o app diz isso na tela).

## 7. Repositórios de referência — o que foi aplicado

| Repositório | Situação | Como foi aplicado |
|---|---|---|
| [anthropics/skills](https://github.com/anthropics/skills) (frontend-design) | Lido e aplicado | Paleta curta com cores nomeadas (verde-conta, ferrugem para atraso, azul-ardósia para estimado) definida antes do código; uma família tipográfica (Figtree) com números tabulares; um elemento memorável (o "saldo restante" em destaque com barra pago/atrasado) em vez de cartões idênticos; listas com divisórias em vez de "kit de cartões"; movimento só na entrada do número principal e respeitando `prefers-reduced-motion`; foco visível, modo escuro, layout responsivo; textos em caixa de frase; erros dizem o que houve e como resolver, sem pedir desculpas; estados vazios convidam à ação; verbos consistentes ("Registrar pagamento" → "Pagamento registrado"). |
| [Jeffallan/claude-skills](https://github.com/Jeffallan/claude-skills) | Lido (catálogo); skills não instaladas | Seguidas as áreas que o catálogo descreve para Next.js, Postgres, API e segurança: Server Actions com validação no servidor, RPCs transacionais com bloqueio de linha (`FOR UPDATE`), índices para os acessos reais, `search_path` fixo em funções `SECURITY DEFINER`, menor privilégio (sem escrita direta), revisão de segurança documentada em `docs/SEGURANCA.md`. O repositório não tem skill específica de Supabase/RLS. |
| [obra/superpowers](https://github.com/obra/superpowers) | Lido e aplicado como método | Testes de domínio escritos junto de cada regra e executados antes de seguir; "verificar o vermelho": os testes de RLS passaram de primeira, então um teste de controle desligou o RLS de propósito para provar que eles detectam vazamento; correções com causa raiz (ex.: tipo recursivo no carregamento de dados, campos apagados após erro no formulário); "evidência antes de afirmar": suíte completa + build + verificação no navegador antes de concluir. |
| [affaan-m/ecc](https://github.com/affaan-m/ecc) | Lido; não instalado | O ECC é um conjunto de configurações/agentes para o Claude Code e tem pouca orientação de UX. Aplicado o fluxo que ele propõe (planejar → testar → implementar → revisar → verificar) e a ideia de começar pelo necessário. Para simplificar a experiência: formulário de dívida em uma página com prévia ao vivo, padrões sensatos (todos participam, divisão igual, 1 parcela, vencimento hoje), linguagem sem jargão ("quem faz o pagamento ao credor", "falta pagar"), confirmação de duplicata em um clique, filtros em uma linha. |
| [Mibayy/token-savior](https://github.com/Mibayy/token-savior) | Lido; **não instalado** | É um servidor MCP em Python que precisa ser instalado e registrado na configuração do Claude Code — uma alteração no ambiente que não foi feita sem sua autorização. Para usar nas próximas etapas: `pip install "token-savior-recall[mcp]"` e `claude mcp add token-savior -- <caminho>/token-savior` (perfil `optimized`). Os números de economia divulgados pelo projeto são autodeclarados. |

## 8. Verificação feita

- `npm test`: **100 testes passando** (unitários + banco com as migrações reais e RLS).
- `npm run lint` (TypeScript estrito) sem erros; `next build` de produção concluído (23 rotas).
- Navegador: páginas públicas conferidas em celular e desktop, modo claro e escuro; validação do cadastro no servidor exibindo mensagens por campo e preservando o que foi digitado.
- **Não verificado** neste ambiente: as telas logadas contra um projeto Supabase real (exige suas credenciais) e o envio real de e-mails. O fluxo completo foi verificado na camada de banco, que é onde as regras são aplicadas; recomenda-se repetir o roteiro abaixo após configurar o Supabase.

Roteiro manual sugerido: criar conta → confirmar e-mail → criar família → convidar por link e aceitar em outra conta → registrar dívida de R$ 100,00 em 3x dividida entre 3 (ver R$ 33,34/33,33/33,33 na prévia) → registrar pagamento parcial → conferir saldo, parte de cada pessoa e situação → confirmar com a responsável → contestar com outra conta → ver o histórico.

## 9. Melhorias futuras (fora do escopo inicial)

1. Testes de ponta a ponta com Playwright contra Supabase local no CI (Docker).
2. Dívidas recorrentes sem fim (aluguel, contas mensais) com geração automática da próxima parcela.
3. Acerto de contas entre membros ("Bruno deve R$ 80 à Ana") com sugestão de mínimo de transferências.
4. Juros compostos e multa/mora calculados automaticamente por regra do contrato.
5. Notificações push (PWA) e WhatsApp; resumo semanal por e-mail.
6. Importação de extrato/fatura (OFX/CSV) com categorização assistida.
7. Exportação em PDF e relatórios anuais para declaração de imposto.
8. Modelo de categorização com embeddings (opt-in), mantendo execução dentro do projeto.
9. Autenticação em dois fatores (Supabase MFA) e login com Google.
10. Moedas além do real e famílias em fusos diferentes no mesmo relatório.
11. Limite de taxa por usuário nas Server Actions (ex.: Upstash) e monitoramento de erros (Sentry).
12. Fluxo controlado de expurgo de dados financeiros após prazo legal, com aprovação de administradores.

## Licença

Distribuído sob a licença MIT. Veja [`LICENSE`](LICENSE).
