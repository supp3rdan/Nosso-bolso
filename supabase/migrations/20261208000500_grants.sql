-- =====================================================================
-- Permissões explícitas nas tabelas.
-- Projetos Supabase recentes não concedem mais acesso automático às tabelas
-- novas para os papéis da API. Sem isto, o app cria a família (via função)
-- mas não consegue ler nada e mostra "Página não encontrada".
-- Quem vê cada linha continua decidido pelo RLS; aqui só liberamos o acesso
-- à tabela, com o mínimo necessário.
-- =====================================================================
grant usage on schema public to authenticated, service_role;

-- Pessoas logadas: leitura (filtrada pelo RLS) e só as escritas que o app faz direto.
grant select on
  public.profiles, public.families, public.family_members, public.family_invitations,
  public.debts, public.debt_participants, public.installments, public.payments,
  public.debt_attachments, public.audit_log, public.notifications, public.notification_preferences,
  public.debt_balances, public.participant_balances
to authenticated;
grant update (full_name, timezone, updated_at) on public.profiles to authenticated;
grant update (name, timezone, insights_enabled, updated_at) on public.families to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert, update on public.notification_preferences to authenticated;
grant insert on public.debt_attachments to authenticated;

-- Chave de serviço (só no servidor: cron de avisos e exclusão de conta).
grant select on all tables in schema public to service_role;
grant update (emailed_at) on public.notifications to service_role;

-- Visitantes sem login: nenhum acesso.
revoke all on all tables in schema public from anon;
