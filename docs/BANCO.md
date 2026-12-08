# Modelo de dados

Banco: PostgreSQL no Supabase. Migrações em `supabase/migrations/` (aplicadas em ordem):

| Arquivo | Conteúdo |
|---|---|
| `20261208000100_schema.sql` | Tabelas, chaves, restrições, índices, gatilho de cadastro e visões de saldo |
| `20261208000200_security.sql` | Funções auxiliares de acesso, RLS, privilégios, auditoria e bloqueio de exclusão |
| `20261208000300_rpc.sql` | Operações transacionais (RPC) usadas pelo app |
| `20261208000400_storage.sql` | Bucket privado de anexos e políticas do Supabase Storage |
| `20261208000500_grants.sql` | Permissões explícitas nas tabelas (projetos Supabase recentes não as concedem automaticamente) |
| `20261208000600_debt_privacy.sql` | Cada dívida visível só para os envolvidos (`is_debt_involved`); criador e pagador precisam estar envolvidos |
| `20261208000700_debt_privacy_storage.sql` | Anexos no Storage seguem a mesma regra |
| `20261208000800_member_creditor.sql` | Dívidas entre membros (`creditor_user_id`): quem recebe confirma, altera a divisão e cancela; não pode estar entre quem deve nem pagar a si mesmo |

## Regras gerais

- **Dinheiro em centavos** (`bigint`), nunca `float`/`numeric` com arredondamento implícito. Moeda fixa `BRL` (restrição `check`).
- **Datas de vencimento** são `date` (dia de calendário). "Hoje" é calculado no fuso do usuário (perfil) ou da família (cron).
- **Nada financeiro é apagado**: gatilhos `forbid_hard_delete` impedem `DELETE` em dívidas, participantes, parcelas, pagamentos e auditoria, inclusive para a chave de serviço. Dívidas são *canceladas* (com motivo) e pagamentos são *estornados*.
- **Escrita só por RPC**: o papel `authenticated` não tem `INSERT/UPDATE/DELETE` nas tabelas financeiras; as funções `SECURITY DEFINER` conferem permissão e invariantes dentro de uma transação.

## Diagrama

```mermaid
erDiagram
  profiles ||--o{ family_members : "participa"
  families ||--o{ family_members : "tem"
  families ||--o{ family_invitations : "convida"
  families ||--o{ debts : "registra"
  debts ||--|{ debt_participants : "dividida entre"
  profiles ||--o{ debt_participants : "deve parte"
  debts ||--|{ installments : "parcelas"
  debts ||--o{ payments : "recebe"
  installments |o--o{ payments : "referência opcional"
  profiles ||--o{ payments : "pagou"
  debts ||--o{ debt_attachments : "anexos"
  families ||--o{ audit_log : "histórico"
  profiles ||--o{ notifications : "recebe"
  profiles ||--|| notification_preferences : "prefere"
```

## Tabelas

| Tabela | Para quê | Pontos importantes |
|---|---|---|
| `profiles` | Dados da pessoa (nome, e-mail, fuso) | `id` = `auth.users.id`. Criado por gatilho no cadastro. Anonimizado na exclusão de conta (LGPD). |
| `families` | A família | `insights_enabled` liga/desliga sugestões automáticas. |
| `family_members` | Quem participa e com qual papel | PK `(family_id, user_id)`; papel `admin` ou `member`; a família nunca fica sem admin. |
| `family_invitations` | Convites por e-mail ou link | Guarda só o **hash SHA-256** do token; expira em 7 dias; estados `pending/accepted/declined/revoked`. |
| `debts` | Dívida/despesa | `principal_cents` + `charges_cents` (juros/multas) = total; `split_method` (`equal/amount/percent`), `periodicity`, `installment_count`, `responsible_user_id` (quem paga o credor), `creditor` (credor de fora, texto) **ou** `creditor_user_id` (membro que recebe; nesse caso é também o `responsible_user_id`), `canceled_at`. |
| `debt_participants` | Parte de cada pessoa | `share_cents` (soma = total, conferida no banco); `percent_bp` em pontos-base (10000 = 100%). |
| `installments` | Parcelas | `unique(debt_id, number)`; soma = total (conferida no banco). |
| `payments` | Pagamentos totais ou parciais | `status`: `registered` e `confirmed` contam no saldo; `disputed` e `reversed` não. Nunca ultrapassam o total (verificado com a dívida travada `FOR UPDATE`). |
| `debt_attachments` | Metadados dos anexos | Arquivo no bucket privado `debt-attachments`, caminho `<família>/<dívida>/<arquivo>`. |
| `audit_log` | Trilha de auditoria | Preenchida por gatilhos em toda inserção/alteração; somente leitura; sem o `token_hash` dos convites. |
| `notifications` | Avisos no app | `dedupe_key` única evita aviso repetido. |
| `notification_preferences` | O que cada pessoa quer receber | Dias de antecedência, tipos de aviso, e-mail. |

## Visões

- `debt_balances` — total, pago (válido) e contestado por dívida.
- `participant_balances` — parte e quanto cada pessoa pagou em cada dívida.

Ambas usam `security_invoker = true`: respeitam o RLS de quem consulta.

## Índices

Criados para os acessos reais do app: listas por família e data (`debts_family_idx`, `payments_family_paid_idx`), vencimentos (`installments_family_due_idx`), saldos por dívida (`payments_debt_idx`), membros por usuário (`family_members_user_idx`), auditoria por família/entidade e convites pendentes por e-mail.

## Como as parcelas são quitadas

Pagamentos válidos quitam as parcelas **em ordem** (a 1ª antes da 2ª…). Uma parcela está *atrasada* quando sua data já passou (no fuso da pessoa) e o acumulado pago não cobre o acumulado devido até ela. A mesma regra existe em TypeScript (`src/lib/domain/status.ts`) e em SQL (`generate_due_notifications`), ambas testadas.
