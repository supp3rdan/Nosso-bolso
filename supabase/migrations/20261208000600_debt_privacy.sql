-- =====================================================================
-- Privacidade das dívidas: cada dívida só é visível para as pessoas
-- ENVOLVIDAS nela, não para a família inteira.
--
-- Envolvida = a pessoa responsável pelo pagamento (responsible_user_id) ou
-- alguém que está na divisão (debt_participants, inclusive quem foi zerado
-- depois, para manter o acesso ao histórico do que já pagou), e que ainda é
-- membro da família.
--
-- Exemplo: família com A, B e C. Uma dívida entre A e B fica invisível para
-- C, inclusive para C administrador: parcelas, pagamentos, anexos, saldos,
-- histórico (auditoria) e relatórios dessa dívida não aparecem para C.
--
-- Regras novas de escrita:
--   * quem cria a dívida precisa estar envolvido nela (senão a criaria e
--     perderia o acesso no mesmo instante);
--   * quem paga precisa estar envolvido na dívida.
-- =====================================================================

create or replace function public.is_debt_involved(p_debt_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.debts d
    join public.family_members m on m.family_id = d.family_id and m.user_id = auth.uid()
    where d.id = p_debt_id
      and (d.responsible_user_id = auth.uid()
           or exists (select 1 from public.debt_participants dp
                      where dp.debt_id = d.id and dp.user_id = auth.uid()))
  );
$$;

revoke execute on function public.is_debt_involved(uuid) from public, anon;
grant execute on function public.is_debt_involved(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Leitura (RLS)
-- ---------------------------------------------------------------------
drop policy debts_select on public.debts;
create policy debts_select on public.debts for select to authenticated
  using (public.is_debt_involved(id));

drop policy participants_select on public.debt_participants;
create policy participants_select on public.debt_participants for select to authenticated
  using (public.is_debt_involved(debt_id));

drop policy installments_select on public.installments;
create policy installments_select on public.installments for select to authenticated
  using (public.is_debt_involved(debt_id));

drop policy payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated
  using (public.is_debt_involved(debt_id));

drop policy attachments_select on public.debt_attachments;
create policy attachments_select on public.debt_attachments for select to authenticated
  using (public.is_debt_involved(debt_id));

drop policy attachments_insert on public.debt_attachments;
create policy attachments_insert on public.debt_attachments for insert to authenticated
  with check (uploaded_by = auth.uid()
              and public.is_debt_involved(debt_id)
              and exists (select 1 from public.debts d where d.id = debt_id and d.family_id = debt_attachments.family_id));

-- Histórico: registros ligados a uma dívida seguem a mesma regra da dívida.
drop policy audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated
  using (
    family_id is not null
    and public.is_family_member(family_id)
    and (
      entity not in ('debts', 'debt_participants', 'installments', 'payments', 'debt_attachments')
      or public.is_debt_involved(
           case when entity = 'debts' then entity_id::uuid
                else coalesce(new_data ->> 'debt_id', old_data ->> 'debt_id')::uuid end)
    )
  );

-- ---------------------------------------------------------------------
-- Operações: toda RPC de dívida passa por _lock_debt, que agora exige
-- envolvimento (inclusive para administradores).
-- ---------------------------------------------------------------------
create or replace function public._lock_debt(p_debt_id uuid)
returns public.debts language plpgsql security definer set search_path = '' as $$
declare
  v public.debts;
begin
  select * into v from public.debts where id = p_debt_id for update;
  if v.id is null or not public.is_debt_involved(v.id) then
    raise exception 'Dívida não encontrada ou sem acesso.' using errcode = '42501';
  end if;
  return v;
end;
$$;

-- Quem cria precisa estar envolvido. Gatilho de restrição adiado para o fim da
-- transação, porque create_debt insere os participantes depois da dívida.
create or replace function public.check_debt_creator_involved()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.responsible_user_id <> new.created_by
     and not exists (select 1 from public.debt_participants
                     where debt_id = new.id and user_id = new.created_by) then
    raise exception 'Você só pode lançar dívidas em que esteja envolvido (como responsável ou na divisão).'
      using errcode = '42501';
  end if;
  return null;
end;
$$;

create constraint trigger debt_creator_involved
  after insert on public.debts
  deferrable initially deferred
  for each row execute function public.check_debt_creator_involved();

-- Quem paga precisa estar envolvido na dívida.
create or replace function public.check_payer_involved()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.debts d
    where d.id = new.debt_id
      and (d.responsible_user_id = new.payer_id
           or exists (select 1 from public.debt_participants dp
                      where dp.debt_id = d.id and dp.user_id = new.payer_id))
  ) then
    raise exception 'Quem pagou precisa estar envolvido nesta dívida.' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger payment_payer_involved
  before insert on public.payments
  for each row execute function public.check_payer_involved();

revoke execute on function public.check_debt_creator_involved(), public.check_payer_involved() from public, anon, authenticated;
