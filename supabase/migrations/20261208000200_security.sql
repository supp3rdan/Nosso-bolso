-- =====================================================================
-- Segurança: funções auxiliares, Row Level Security, privilégios e auditoria
-- =====================================================================

-- Funções auxiliares. SECURITY DEFINER evita recursão de RLS ao consultar
-- family_members de dentro das próprias políticas.
create or replace function public.is_family_member(p_family_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.family_members
    where family_id = p_family_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_family_admin(p_family_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.family_members
    where family_id = p_family_id and user_id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.shares_family_with(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.family_members a
    join public.family_members b on a.family_id = b.family_id
    where a.user_id = auth.uid() and b.user_id = p_user_id
  );
$$;

create or replace function public.current_user_email()
returns text
language sql stable security definer set search_path = ''
as $$
  select lower(email) from auth.users where id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- RLS em todas as tabelas
-- ---------------------------------------------------------------------
alter table public.profiles                 enable row level security;
alter table public.families                 enable row level security;
alter table public.family_members           enable row level security;
alter table public.family_invitations       enable row level security;
alter table public.debts                    enable row level security;
alter table public.debt_participants        enable row level security;
alter table public.installments             enable row level security;
alter table public.payments                 enable row level security;
alter table public.debt_attachments         enable row level security;
alter table public.audit_log                enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notifications            enable row level security;

-- Perfis: vejo o meu e o de quem está em alguma família comigo.
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_family_with(id));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Famílias
create policy families_select on public.families for select to authenticated
  using (public.is_family_member(id));
create policy families_update_admin on public.families for update to authenticated
  using (public.is_family_admin(id)) with check (public.is_family_admin(id));

-- Membros
create policy members_select on public.family_members for select to authenticated
  using (public.is_family_member(family_id));

-- Convites: administradores da família veem; o convidado vê os endereçados ao seu e-mail.
create policy invitations_select on public.family_invitations for select to authenticated
  using (
    public.is_family_admin(family_id)
    or (email is not null and lower(email) = public.current_user_email())
  );

-- Dados financeiros: somente leitura direta para membros; escrita só via RPC.
create policy debts_select on public.debts for select to authenticated
  using (public.is_family_member(family_id));
create policy participants_select on public.debt_participants for select to authenticated
  using (public.is_family_member(family_id));
create policy installments_select on public.installments for select to authenticated
  using (public.is_family_member(family_id));
create policy payments_select on public.payments for select to authenticated
  using (public.is_family_member(family_id));
create policy attachments_select on public.debt_attachments for select to authenticated
  using (public.is_family_member(family_id));
create policy attachments_insert on public.debt_attachments for insert to authenticated
  with check (public.is_family_member(family_id) and uploaded_by = auth.uid()
              and exists (select 1 from public.debts d where d.id = debt_id and d.family_id = debt_attachments.family_id));

create policy audit_select on public.audit_log for select to authenticated
  using (family_id is not null and public.is_family_member(family_id));

-- Notificações e preferências: somente as próprias.
create policy notifications_select_own on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy prefs_select_own on public.notification_preferences for select to authenticated
  using (user_id = auth.uid());
create policy prefs_insert_own on public.notification_preferences for insert to authenticated
  with check (user_id = auth.uid());
create policy prefs_update_own on public.notification_preferences for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Privilégios (menor privilégio, além do RLS)
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on
  public.profiles, public.families, public.family_members, public.family_invitations,
  public.debts, public.debt_participants, public.installments, public.payments,
  public.debt_attachments, public.audit_log, public.notifications, public.notification_preferences
from authenticated;

grant update (full_name, timezone, updated_at) on public.profiles to authenticated;
grant update (name, timezone, insights_enabled, updated_at) on public.families to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant insert, update on public.notification_preferences to authenticated;
grant insert on public.debt_attachments to authenticated;
grant select on public.debt_balances, public.participant_balances to authenticated;

-- Funções: ninguém anônimo executa nada; autenticados só as auxiliares de RLS.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_family_member(uuid), public.is_family_admin(uuid),
  public.shares_family_with(uuid), public.current_user_email() to authenticated;

-- ---------------------------------------------------------------------
-- Auditoria automática
-- ---------------------------------------------------------------------
create or replace function public.audit_row()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_family uuid;
  v_id text;
begin
  v_old := v_old - 'token_hash';
  v_new := v_new - 'token_hash';
  v_family := case when tg_table_name = 'families' then (v_row ->> 'id')::uuid
                   else (v_row ->> 'family_id')::uuid end;
  v_id := coalesce(v_row ->> 'id', concat_ws(':', v_row ->> 'debt_id', v_row ->> 'family_id', v_row ->> 'user_id'));
  insert into public.audit_log (family_id, actor_id, entity, entity_id, action, old_data, new_data)
  values (v_family, auth.uid(), tg_table_name, v_id, lower(tg_op), v_old, v_new);
  return coalesce(new, old);
end;
$$;

create trigger audit_families      after insert or update or delete on public.families          for each row execute function public.audit_row();
create trigger audit_members       after insert or update or delete on public.family_members    for each row execute function public.audit_row();
create trigger audit_invitations   after insert or update or delete on public.family_invitations for each row execute function public.audit_row();
create trigger audit_debts         after insert or update or delete on public.debts             for each row execute function public.audit_row();
create trigger audit_participants  after insert or update or delete on public.debt_participants for each row execute function public.audit_row();
create trigger audit_installments  after insert or update or delete on public.installments      for each row execute function public.audit_row();
create trigger audit_payments      after insert or update or delete on public.payments          for each row execute function public.audit_row();

-- Proteção contra exclusão definitiva de registros financeiros, inclusive por
-- engano com a chave de serviço. Exclusão controlada exige desligar este
-- gatilho explicitamente, em uma migração revisada.
create or replace function public.forbid_hard_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Registros financeiros não podem ser excluídos definitivamente (%). Cancele ou estorne.', tg_table_name
    using errcode = 'P0001';
end;
$$;

create trigger no_delete_debts        before delete on public.debts             for each row execute function public.forbid_hard_delete();
create trigger no_delete_participants before delete on public.debt_participants for each row execute function public.forbid_hard_delete();
create trigger no_delete_installments before delete on public.installments      for each row execute function public.forbid_hard_delete();
create trigger no_delete_payments     before delete on public.payments          for each row execute function public.forbid_hard_delete();
create trigger no_delete_audit        before delete or update on public.audit_log for each row execute function public.forbid_hard_delete();

-- Mantém updated_at
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger touch_profiles before update on public.profiles for each row execute function public.touch_updated_at();
create trigger touch_families before update on public.families for each row execute function public.touch_updated_at();
create trigger touch_debts    before update on public.debts    for each row execute function public.touch_updated_at();
