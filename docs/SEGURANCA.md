# Segurança, privacidade e integridade financeira

## Camadas de proteção

1. **Proxy (`src/proxy.ts`)** — renova a sessão do Supabase e manda para `/entrar` quem tenta abrir página privada sem login.
2. **Servidor da aplicação** — `requireUser()` / `requireFamily()` (`src/lib/auth.ts`) validam a sessão com `auth.getUser()` (consulta o Supabase, não confia só no cookie) e a participação na família; quem não é membro recebe 404. Todo dado recebido é validado com Zod (`src/lib/validation.ts`), e divisão/parcelas são **recalculadas no servidor** (a prévia do navegador é só conveniência).
3. **Banco (RLS + privilégios + RPC)** — a última e mais importante barreira; vale mesmo que alguém chame a API do Supabase diretamente com a chave pública.

## Políticas de Row Level Security

| Tabela | SELECT | Escrita |
|---|---|---|
| `profiles` | a própria pessoa e quem divide alguma família com ela | UPDATE só do próprio (colunas `full_name`, `timezone`) |
| `families` | membros | UPDATE só admin (`name`, `timezone`, `insights_enabled`) |
| `family_members` | membros da mesma família | só via RPC |
| `family_invitations` | admins da família, ou o convidado (mesmo e-mail) | só via RPC |
| `debts`, `debt_participants`, `installments`, `payments` | **só os envolvidos na dívida** (`is_debt_involved`) | só via RPC (sem INSERT/UPDATE/DELETE para `authenticated`) |
| `debt_attachments` | só os envolvidos na dívida | INSERT por envolvido, com a dívida da mesma família |
| `audit_log` | membros; linhas de dívida/parcela/pagamento só para os envolvidos naquela dívida | ninguém (gatilhos); UPDATE/DELETE bloqueados até para o dono do banco |
| `notifications` | só as próprias | UPDATE só `read_at` |
| `notification_preferences` | só as próprias | INSERT/UPDATE só as próprias |
| `storage.objects` (`debt-attachments`) | envolvidos na dívida da pasta | INSERT por envolvidos, na pasta de uma dívida da família |

As funções `is_family_member`, `is_family_admin`, `shares_family_with` e `current_user_email` são `SECURITY DEFINER` com `search_path = ''` para evitar recursão de RLS e sequestro de `search_path`. O papel `anon` não tem acesso a nenhuma tabela nem função.

## Privacidade das dívidas dentro da família

Cada dívida só é visível para as pessoas **envolvidas**: quem faz o pagamento ao credor (`responsible_user_id`) e quem está na divisão (`debt_participants`, inclusive quem teve a parte zerada depois), desde que ainda sejam membros. Ser administrador **não** dá acesso a dívidas alheias. Ex.: família com A, B e C, dívida entre A e B: C não vê a dívida, as parcelas, os pagamentos, os anexos, os saldos nem o histórico dela.

- Regra central: função `public.is_debt_involved(debt_id)` (migração `20261208000600_debt_privacy.sql`), usada pelo RLS e por `_lock_debt` (portanto por todas as RPCs de dívida e pagamento).
- Quem cria a dívida precisa estar envolvido (gatilho `debt_creator_involved`); quem paga também (gatilho `payment_payer_involved`).
- Painel, relatórios, exportações e sugestões leem pelo cliente do usuário, então mostram só as dívidas que ele vê. O cron (chave de serviço) só avisa os envolvidos.
- Testes: `tests/db/privacy.test.ts`.
- **Dívidas entre membros** (`creditor_user_id`): quem recebe é o `responsible_user_id`, logo já é envolvido. Só ele confirma pagamentos, altera a divisão e cancela; ser administrador não basta (evita que um admin devedor confirme o próprio pagamento). Testes: `tests/db/member-debts.test.ts`.

## Como os testes provam o isolamento

`tests/db/security.test.ts` roda **as migrações reais** em um PostgreSQL embutido (PGlite) com os papéis do Supabase e verifica, entre outros:

- quem não é membro não lê nenhuma linha de `families`, `family_members`, `debts`, `debt_participants`, `installments`, `payments`, `audit_log` e das visões de saldo da outra família, nem os perfis de quem está nela;
- não consegue criar dívida, pagamento ou convite na família alheia, nem incluir alguém de fora numa divisão;
- membro não faz `UPDATE/DELETE/INSERT` direto em tabelas financeiras, nem se promove a admin;
- ninguém apaga registro financeiro (nem o dono do banco);
- visitante sem login não lê nem executa nada; usuário comum não dispara o cron.

Um teste de controle (feito durante o desenvolvimento) desligou o RLS de propósito e confirmou que o mesmo tipo de consulta passa a vazar dados — ou seja, os testes realmente detectam a falha.

Para conferir num projeto Supabase real, entre com duas contas de famílias diferentes e tente, no console do navegador, `await supabase.from('debts').select('*')`: só aparecem as dívidas da sua família em que você está envolvido.

## Integridade financeira

- Valores em **centavos inteiros** no banco, no servidor e no navegador. Divisões usam resto distribuído (igualitária) e maior resto (percentual), com `BigInt` para não perder precisão; a soma sempre fecha (testado em centenas de combinações).
- `create_debt` recusa divisão ou parcelas que não fechem ao centavo; `register_payment` trava a dívida (`SELECT … FOR UPDATE`) e recusa pagamento acima do saldo, evitando corrida entre dois pagamentos simultâneos.
- Contestado/estornado deixa de contar no saldo; voltar a confirmar um contestado também é checado contra o saldo.
- Tudo é auditado por gatilhos (quem, quando, antes/depois). Não há exclusão definitiva: dívidas são canceladas com motivo; pagamentos, estornados.
- O app **não movimenta dinheiro** nem se conecta a bancos.

## Segredos e configuração

- Só `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` vão ao navegador (a chave pública depende do RLS, que está ativo em todas as tabelas).
- `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET` e `RESEND_API_KEY` ficam só no servidor (`import "server-only"` impede importar por engano em componente de cliente).
- `.env*` está no `.gitignore`; `.env.example` não tem segredos.
- Cabeçalhos de segurança (HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`) em `next.config.ts`. A Vercel serve tudo via HTTPS; o Supabase criptografa dados em repouso.
- Redirecionamentos pós-login só aceitam caminhos internos (sem redirecionamento aberto). Exportação CSV neutraliza fórmulas (`=`, `+`, `-`, `@`).
- Token de convite: 244 bits aleatórios, uso único, 7 dias, guardado só como SHA-256.

## LGPD

- **Acesso e portabilidade**: `Minha conta → Baixar meus dados` e exportação JSON/CSV por família.
- **Eliminação**: `Minha conta → Excluir conta` anonimiza nome e e-mail, remove a pessoa das famílias, apaga avisos e preferências e remove o login no Supabase Auth. Lançamentos financeiros ficam na família sem identificar a pessoa, para não corromper as contas dos demais (base legal de legítimo interesse/cumprimento de obrigação; ajuste com seu jurídico).
- **Minimização**: só nome, e-mail e fuso. Sugestões automáticas rodam dentro do app, sem enviar dados a terceiros, e podem ser desligadas por família.
