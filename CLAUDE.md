# CLAUDE.md — guia rápido do projeto para a IA

Leia isto antes de mexer no código. Serve para entender o projeto sem reler tudo (economiza tokens) e para não repetir erros já corrigidos.

@AGENTS.md

## Como manter este documento (obrigatório)

- **Atualize este arquivo no mesmo commit** sempre que mudar arquitetura, regra de negócio, comando, convenção, variável de ambiente ou corrigir um bug que possa voltar.
- Todo bug corrigido que tenha uma causa "de armadilha" vira uma linha em **Erros que não podem voltar** (sintoma → causa → regra).
- Seja curto: só o que não dá para descobrir rápido lendo o código. Detalhes longos vão para `docs/` e aqui fica só o link.
- Remova o que ficar desatualizado. Informação errada aqui é pior que nenhuma.

## O que é

"Nosso Bolso / Finanças em Família": app web em **português do Brasil** para famílias organizarem dívidas compartilhadas, parcelas e pagamentos. Valores em R$, datas no fuso de cada pessoa. Não movimenta dinheiro nem conecta a bancos.

## Stack

Next.js 16 (App Router, Server Components, Server Actions) + React 19 + TypeScript · Supabase (Postgres, Auth, Storage, RLS) via `@supabase/ssr` · Zod 4 · Vitest + PGlite (Postgres em WASM) · CSS próprio (sem framework) · Deploy: GitHub → Vercel (push na `main` publica) + Vercel Cron.

**Next 16 é diferente do que você conhece** (ver `AGENTS.md`): o middleware chama-se `src/proxy.ts` (função `proxy`); `headers()`, `cookies()` e `params` são **assíncronos** (`await`). Consulte `node_modules/next/dist/docs/` antes de usar uma API do Next.

## Comandos

```bash
npm ci                 # instalar
npm run dev            # http://localhost:3000 (precisa de .env.local, ver .env.example)
npm run lint           # tsc --noEmit (é a checagem de tipos; não há ESLint configurado)
npm test               # unitários + banco (migrações reais no PGlite, sem Docker)
npm run build          # para compilar sem Supabase: NEXT_PUBLIC_SUPABASE_URL=https://x.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=x
```

CI (`.github/workflows/ci.yml`) roda tipos + testes + build em todo push/PR. Rode os três antes de enviar.

## Arquitetura (onde fica cada coisa)

- `src/lib/domain/` — **regras puras** (dinheiro em centavos, datas, divisão, parcelas, situação). Sem banco nem React; usado no servidor e na prévia do navegador. Testes em `tests/unit/`.
- `src/lib/actions/` — Server Actions (backend). Validam com Zod (`src/lib/validation.ts`), recalculam divisão/parcelas no servidor e chamam **RPCs** do Postgres.
- `src/lib/data/` — leituras e agregações (painel, relatórios). Sempre com o cliente do usuário (RLS aplica).
- `src/lib/insights/` — sugestões explicáveis (categoria, duplicatas, previsão, anomalias), opcionais por família.
- `src/lib/auth.ts` — `requireUser()` / `requireFamily()` (404 para quem não é membro).
- `src/lib/env.ts` — variáveis de ambiente; `requestSiteUrl()` monta URLs públicas.
- `src/lib/supabase/` — `server.ts` (sessão do usuário) e `admin.ts` (chave de serviço: **só** cron e exclusão de conta).
- `src/app/` — rotas: `(auth)/` login/cadastro; `(app)/f/[familyId]/` painel, dívidas, membros, relatórios, histórico; `api/` export, cron, health.
- `supabase/migrations/` — esquema, RLS, RPCs, storage, grants, privacidade. `supabase/seed.sql` = dados fictícios.
- `tests/db/` — fluxo, segurança, privacidade, seed, rodando as migrações reais (`harness.ts` simula o Supabase; ignora arquivos com "storage" no nome).
- Docs detalhadas: `docs/BANCO.md` (modelo de dados), `docs/API.md` (actions/RPCs), `docs/SEGURANCA.md` (RLS e privacidade).

## Regras de negócio e invariantes (não quebrar)

- **Dinheiro sempre em centavos inteiros** (`bigint` no banco, inteiros/BigInt no TS). Nunca float. Somas de divisão e de parcelas têm que fechar ao centavo (o banco confere).
- **Escrita financeira só via RPC** (`SECURITY DEFINER`, `search_path = ''`). O papel `authenticated` não tem INSERT/UPDATE/DELETE nas tabelas financeiras.
- **Nada financeiro é apagado**: dívida é *cancelada* (com motivo), pagamento é *estornado*. Gatilhos bloqueiam DELETE até para a chave de serviço. Auditoria por gatilhos, imutável.
- **Privacidade das dívidas**: uma dívida só é visível para os **envolvidos** = responsável pelo pagamento (`responsible_user_id`) + quem está em `debt_participants` (ainda membros da família). Administrador **não** vê dívida alheia. Regra central: `public.is_debt_involved(debt_id)`, usada no RLS de `debts`, `debt_participants`, `installments`, `payments`, `debt_attachments`, `audit_log` (linhas de dívida), Storage e em `_lock_debt` (todas as RPCs de dívida). Quem cria e quem paga precisam estar envolvidos (gatilhos). Testes: `tests/db/privacy.test.ts`.
- **Dívidas entre membros**: o credor pode ser alguém de fora (`debts.creditor`, texto) ou um membro (`debts.creditor_user_id`). Com credor membro, ele também é o `responsible_user_id` (por isso a privacidade e os avisos funcionam sem código extra), não pode estar na divisão, não pode ser pagador e é **o único** que confirma pagamentos, altera a divisão, edita e cancela (nem admin devedor pode). Ex.: A deve B → credor B, divisão [A]; A e B devem C → credor C, divisão [A, B]. Painel "Entre vocês" = `src/lib/domain/ledger.ts`. Testes: `tests/db/member-debts.test.ts`, `tests/unit/ledger.test.ts`.
- Pagamento `disputed`/`reversed` não conta no saldo. `register_payment` trava a dívida (`FOR UPDATE`) e recusa valor acima do saldo.
- Textos da interface e mensagens de erro em português, dizendo o que houve e como resolver.

## Boas práticas do projeto

- Mudança no banco = **nova migração** com timestamp maior (`supabase/migrations/AAAAMMDDHHMMSS_nome.sql`). **Nunca edite migração já aplicada** em produção. Toda tabela/visão nova precisa de `grant` explícito (ver abaixo) e RLS.
- Mudança de permissão/visibilidade = teste em `tests/db/` provando quem vê e quem **não** vê. Confira que o teste falha sem a mudança.
- Validar entrada com Zod no servidor; não confiar em cálculos do navegador.
- Não usar `createAdminClient()` (chave de serviço) para leituras de usuário: ignora o RLS e vazaria dados.
- Links enviados a outras pessoas (convites, e-mails) usam `await requestSiteUrl()`, nunca `env.siteUrl` dentro de requisição.
- Segredos só no servidor (`import "server-only"`); `.env*` fora do git (exceto `.env.example`).

## Erros que não podem voltar

| Sintoma | Causa | Regra |
|---|---|---|
| "Página não encontrada" logo após criar a família | Supabase novo não concede acesso automático a tabelas novas; RPC funcionava mas SELECT falhava | Toda tabela/visão nova recebe `grant` explícito (`20261208000500_grants.sql`). O harness de testes simula esse cenário restritivo. |
| Link de convite saindo como `http://localhost:3000/...` | `NEXT_PUBLIC_SITE_URL` ausente na Vercel e fallback fixo em localhost | Usar `requestSiteUrl()` (`src/lib/env.ts`), que cai no endereço da requisição/Vercel. |
| Membro enxergava dívidas de que não participa | RLS liberava leitura para toda a família | Visibilidade por `is_debt_involved`. Não voltar a usar `is_family_member` sozinho em políticas de dados de dívida. |
| Admin devedor confirmava o próprio pagamento ou cancelava a própria dívida | Regras de admin valiam também para dívidas entre membros | Em dívida com `creditor_user_id`, só quem recebe confirma/gerencia (gatilho `payment_member_confirmation`, `_can_manage_debt`, `cancel_debt`). |
| "Muitas tentativas" no primeiro cadastro de alguém | SMTP padrão do Supabase permite ~2 e-mails/hora para o projeto todo (`over_email_send_rate_limit`) | Produção precisa de SMTP próprio (ex.: Resend) em Authentication → Emails → SMTP e limite ajustado em Authentication → Rate Limits. No código, tratar `over_email_send_rate_limit` separado do 429 genérico. |

## Git e autoria

- Commits **somente no nome do dono do repositório** (`supp3rdan`). **Não** adicionar `Co-Authored-By: Claude`, `Claude-Session` nem qualquer atribuição a IA em commits ou PRs; o Claude não deve aparecer como contribuidor.
- Push direto na `main` publica em produção (Vercel): só com autorização explícita.
