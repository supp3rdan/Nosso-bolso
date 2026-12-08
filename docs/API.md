# API

O app usa três camadas, todas no servidor:

1. **Server Actions** (Next.js) — recebem os formulários, validam com Zod, recalculam divisão e parcelas e chamam o banco.
2. **Funções RPC do Postgres** (Supabase) — conferem permissão e invariantes e gravam tudo em uma transação.
3. **Rotas HTTP** (`src/app/api`) — exportações, cron e verificação de saúde.

Toda chamada ao banco usa a sessão da pessoa (chave pública + cookie), então o **RLS vale sempre**. A chave de serviço só aparece em `src/lib/supabase/admin.ts` (cron e exclusão de conta).

## Rotas HTTP

| Método e caminho | Quem pode | O que faz |
|---|---|---|
| `GET /api/health` | qualquer um | `{ ok: true }` para monitoramento |
| `GET /api/families/:id/export?format=csv&status=&category=&member=&from=&to=` | membros da família | Planilha CSV (`;`, UTF-8 com BOM, compatível com Excel) de dívidas e pagamentos, respeitando os filtros |
| `GET /api/families/:id/export?format=json` | membros da família | Tudo da família em JSON (valores em centavos), incluindo auditoria |
| `GET /api/account/export` | a própria pessoa | Portabilidade (LGPD): perfil, famílias, preferências, avisos e lançamentos visíveis |
| `GET /api/cron/notifications` | Vercel Cron (`Authorization: Bearer $CRON_SECRET`) | Gera avisos de vencimento/atraso sem duplicar e envia e-mails pendentes se `RESEND_API_KEY` existir |
| `GET /auth/confirm?code=…` ou `?token_hash=…&type=…&next=/…` | links de e-mail | Confirma cadastro / recuperação de senha e redireciona (apenas para caminhos internos) |

Quem não é membro recebe **404** nas rotas de família (não revelamos se ela existe).

## Server Actions (`src/lib/actions`)

| Ação | Arquivo | Chama |
|---|---|---|
| `signUp`, `signIn`, `signOut`, `requestPasswordReset`, `updatePassword` | `auth.ts` | Supabase Auth |
| `createFamily`, `createInvite`, `revokeInvite`, `respondInvite`, `respondInviteById`, `setMemberRole`, `removeMember`, `updateFamilySettings` | `families.ts` | RPCs de família |
| `createDebt`, `suggestCategoryAction`, `updateDebtDetails`, `updateDebtSplit`, `cancelDebt`, `uploadAttachment` | `debts.ts` | RPCs de dívida, Storage |
| `registerPayment`, `reviewPayment` | `payments.ts` | RPCs de pagamento |
| `updateProfile`, `updatePreferences`, `markAllNotificationsRead`, `deleteAccount` | `account.ts` | tabelas próprias, `anonymize_my_account`, Auth Admin |

Todas retornam `{ ok?, message?, fieldErrors?, duplicates?, data? }` com mensagens em português.

## Funções RPC (Postgres)

Chame com `supabase.rpc(nome, parâmetros)`. Erros de regra de negócio vêm com mensagem em português e códigos `22023` (dado inválido), `42501` (sem permissão), `23505` (duplicado), `P0002` (não encontrado).

### Famílias e convites

| Função | Permissão | Descrição |
|---|---|---|
| `create_family(p_name, p_timezone)` → `uuid` | logado | Cria a família e torna quem criou administrador |
| `create_invitation(p_family_id, p_email?, p_role)` → `(invitation_id, token)` | admin | Convite por e-mail (só aquele e-mail aceita) ou por link (`p_email` nulo). Token aleatório de 244 bits, guardado só como hash |
| `get_invitation(p_token)` | logado | Nome da família, quem convidou, papel e situação |
| `accept_invitation(p_token)` → `family_id` | logado | Valida token, validade, uso único e e-mail |
| `decline_invitation(p_token)` | logado | Recusa |
| `respond_invitation_by_id(p_invitation_id, p_accept)` → `family_id` | o convidado (mesmo e-mail) | Aceita/recusa pela lista "Convites para você", sem precisar do link |
| `revoke_invitation(p_invitation_id)` | admin | Cancela convite pendente |
| `set_member_role(p_family_id, p_user_id, p_role)` | admin | Muda papel; impede família sem admin |
| `remove_member(p_family_id, p_user_id)` | admin, ou a própria pessoa | Remove/sai; impede família sem admin |

### Dívidas

`create_debt(p_debt jsonb)` → `uuid` (membro):

```json
{
  "family_id": "uuid",
  "description": "Conserto da geladeira",
  "category": "moradia",
  "principal_cents": 30000,
  "charges_cents": 0,
  "creditor": "Assistência X",
  "creditor_user_id": null,          // ou o id de um membro que recebe (dívida entre membros)
  "responsible_user_id": "uuid",
  "split_method": "equal",
  "installment_count": 3,
  "periodicity": "monthly",
  "notes": null,
  "participants": [{ "user_id": "uuid", "share_cents": 10000, "percent_bp": null }],
  "installments": [{ "number": 1, "due_date": "2027-01-10", "amount_cents": 10000 }]
}
```

O banco recusa se: alguém não for membro; a soma das partes ou das parcelas não bater **ao centavo** com principal + encargos; percentuais não somarem 100%; partes iguais diferirem em mais de 1 centavo; datas fora de ordem.

| Função | Permissão | Descrição |
|---|---|---|
| `update_debt_split(p_debt_id, p_split_method, p_participants)` | admin ou quem criou | Refaz a divisão (quem sai fica com parte 0, para manter o histórico) |
| `update_debt_details(p_debt_id, p_description, p_category, p_creditor, p_notes)` | admin ou quem criou | Edita dados descritivos |
| `cancel_debt(p_debt_id, p_reason)` | admin envolvido; em dívida entre membros, só quem recebe | Cancelamento lógico (ou perdão) com motivo obrigatório |

### Pagamentos

| Função | Permissão | Descrição |
|---|---|---|
| `register_payment(p_debt_id, p_payer_id, p_amount_cents, p_paid_at, p_installment_id?, p_note?)` → `uuid` | membro | Trava a dívida, recusa valor acima do saldo, data futura, dívida cancelada; avisa os envolvidos |
| `review_payment(p_payment_id, p_status, p_note?)` | ver abaixo | `confirmed`: responsável pela dívida (que não seja quem pagou/registrou) ou admin; em dívida entre membros, **só quem recebe**. `disputed`: qualquer membro exceto quem registrou, com motivo. `reversed`: só admin, com motivo |

### Sistema e LGPD

| Função | Permissão | Descrição |
|---|---|---|
| `generate_due_notifications(p_today?)` → `int` | só `service_role` | Avisos de vencimento próximo e atraso, uma vez por parcela/pessoa |
| `anonymize_my_account()` | logado | Anonimiza perfil, sai das famílias (promovendo outro admin se preciso), apaga avisos |
