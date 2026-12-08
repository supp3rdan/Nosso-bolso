-- =====================================================================
-- Dívidas entre membros da família.
--
-- Uma dívida pode ter como credor alguém de fora (texto livre em
-- `creditor`, como antes) OU um membro da família (`creditor_user_id`).
-- Exemplos (família A, B, C):
--   * A deve a B        -> creditor_user_id = B, divisão: A
--   * A e B devem a C   -> creditor_user_id = C, divisão: A e B
--
-- Quando o credor é um membro, ele também é o `responsible_user_id`: é quem
-- recebe e confirma os pagamentos. Assim continuam valendo, sem mudanças,
-- a privacidade (`is_debt_involved` já inclui o responsável), a confirmação
-- de pagamentos (`review_payment`) e os avisos (`register_payment` e cron).
-- =====================================================================

alter table public.debts
  add column creditor_user_id uuid references public.profiles(id);

alter table public.debts
  add constraint debts_member_creditor_is_responsible
  check (creditor_user_id is null or creditor_user_id = responsible_user_id);

create index debts_creditor_user_idx on public.debts (family_id, creditor_user_id) where creditor_user_id is not null;

-- O credor não pode ter parte na própria dívida (ninguém deve a si mesmo).
-- Adiado para o fim da transação: create_debt insere a dívida e depois a divisão.
create or replace function public.check_creditor_not_debtor()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.debts d
    where d.id = new.debt_id and d.creditor_user_id = new.user_id and new.share_cents > 0
  ) then
    raise exception 'Quem recebe a dívida não pode estar na divisão de quem deve.' using errcode = '22023';
  end if;
  return null;
end;
$$;

create constraint trigger participant_not_creditor
  after insert or update on public.debt_participants
  deferrable initially deferred
  for each row execute function public.check_creditor_not_debtor();

-- Quem paga precisa estar envolvido e, em dívida entre membros, não pode ser o próprio credor.
create or replace function public.check_payer_involved()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_debt public.debts;
begin
  select * into v_debt from public.debts where id = new.debt_id;
  if v_debt.creditor_user_id is not null and v_debt.creditor_user_id = new.payer_id then
    raise exception 'Quem recebe a dívida não pode registrar pagamento para si mesmo.' using errcode = '22023';
  end if;
  if not (v_debt.responsible_user_id = new.payer_id
          or exists (select 1 from public.debt_participants dp
                     where dp.debt_id = v_debt.id and dp.user_id = new.payer_id)) then
    raise exception 'Quem pagou precisa estar envolvido nesta dívida.' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_creditor_not_debtor(), public.check_payer_involved() from public, anon, authenticated;

-- create_debt passa a aceitar `creditor_user_id` (opcional) no jsonb.
create or replace function public.create_debt(p_debt jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  v_family uuid := (p_debt ->> 'family_id')::uuid;
  v_principal bigint := (p_debt ->> 'principal_cents')::bigint;
  v_charges bigint := coalesce((p_debt ->> 'charges_cents')::bigint, 0);
  v_creditor_user uuid := nullif(p_debt ->> 'creditor_user_id', '')::uuid;
  v_responsible uuid := coalesce(v_creditor_user, (p_debt ->> 'responsible_user_id')::uuid);
  v_total bigint;
  v_n int := (p_debt ->> 'installment_count')::int;
  v_inst jsonb := p_debt -> 'installments';
  v_id uuid;
  v_sum bigint;
  v_cnt int;
  v_bad int;
begin
  perform public._require_member(v_family, false);
  if v_principal is null or v_principal <= 0 then
    raise exception 'Informe um valor maior que zero.' using errcode = '22023';
  end if;
  if v_charges < 0 then
    raise exception 'Juros e encargos não podem ser negativos.' using errcode = '22023';
  end if;
  v_total := v_principal + v_charges;

  if v_creditor_user is not null then
    if not exists (select 1 from public.family_members where family_id = v_family and user_id = v_creditor_user) then
      raise exception 'Quem recebe a dívida precisa ser membro da família.' using errcode = '22023';
    end if;
  elsif not exists (select 1 from public.family_members where family_id = v_family and user_id = v_responsible) then
    raise exception 'A pessoa responsável pelo pagamento precisa ser membro da família.' using errcode = '22023';
  end if;

  perform public._check_split(v_family, v_total, p_debt ->> 'split_method', p_debt -> 'participants');

  if jsonb_typeof(v_inst) <> 'array' then
    raise exception 'Parcelas ausentes.' using errcode = '22023';
  end if;
  select count(*), coalesce(sum((x ->> 'amount_cents')::bigint), 0),
         count(*) filter (where (x ->> 'amount_cents')::bigint <= 0
                             or (x ->> 'number')::int <> ord::int)
    into v_cnt, v_sum, v_bad
    from jsonb_array_elements(v_inst) with ordinality as t(x, ord);
  if v_cnt <> v_n or v_bad > 0 then
    raise exception 'As parcelas estão inconsistentes. Recarregue a página e tente de novo.' using errcode = '22023';
  end if;
  if v_sum <> v_total then
    raise exception 'A soma das parcelas (% centavos) não bate com o total (% centavos).', v_sum, v_total using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_inst) with ordinality as t(x, ord)
    join jsonb_array_elements(v_inst) with ordinality as t2(y, ord2) on ord2 = ord + 1
    where (y ->> 'due_date')::date < (x ->> 'due_date')::date
  ) then
    raise exception 'As datas das parcelas precisam estar em ordem.' using errcode = '22023';
  end if;

  insert into public.debts (
    family_id, description, category, principal_cents, charges_cents, creditor, creditor_user_id, responsible_user_id,
    split_method, installment_count, periodicity, first_due_date, notes, created_by
  ) values (
    v_family, trim(p_debt ->> 'description'), coalesce(nullif(p_debt ->> 'category', ''), 'outros'),
    v_principal, v_charges,
    case when v_creditor_user is null then nullif(trim(p_debt ->> 'creditor'), '') end,
    v_creditor_user, v_responsible,
    p_debt ->> 'split_method', v_n, p_debt ->> 'periodicity', (v_inst -> 0 ->> 'due_date')::date,
    nullif(trim(p_debt ->> 'notes'), ''), v_user
  ) returning id into v_id;

  insert into public.debt_participants (debt_id, family_id, user_id, share_cents, percent_bp)
  select v_id, v_family, (x ->> 'user_id')::uuid, (x ->> 'share_cents')::bigint, (x ->> 'percent_bp')::int
    from jsonb_array_elements(p_debt -> 'participants') x;

  insert into public.installments (debt_id, family_id, number, due_date, amount_cents)
  select v_id, v_family, (x ->> 'number')::int, (x ->> 'due_date')::date, (x ->> 'amount_cents')::bigint
    from jsonb_array_elements(v_inst) x;

  return v_id;
end;
$$;

-- Em dívida entre membros, quem decide é QUEM RECEBE: só ele edita, altera a
-- divisão, cancela (ex.: perdoa) e confirma pagamentos. Ser administrador não
-- basta: um administrador que é o devedor não pode confirmar o próprio
-- pagamento nem cancelar a própria dívida.
create or replace function public._can_manage_debt(p_debt public.debts)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_debt.creditor_user_id is not null then p_debt.creditor_user_id = auth.uid()
    else public.is_family_admin(p_debt.family_id) or p_debt.created_by = auth.uid()
  end;
$$;

create or replace function public.cancel_debt(p_debt_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_debt public.debts;
begin
  perform public._require_user();
  v_debt := public._lock_debt(p_debt_id);
  if v_debt.creditor_user_id is not null then
    if v_debt.creditor_user_id <> auth.uid() then
      raise exception 'Somente quem recebe a dívida pode cancelá-la.' using errcode = '42501';
    end if;
  elsif not public.is_family_admin(v_debt.family_id) then
    raise exception 'Somente administradores podem cancelar uma dívida.' using errcode = '42501';
  end if;
  if coalesce(char_length(trim(p_reason)), 0) < 3 then
    raise exception 'Explique o motivo do cancelamento.' using errcode = '22023';
  end if;
  update public.debts set canceled_at = now(), canceled_by = auth.uid(), cancel_reason = trim(p_reason)
   where id = p_debt_id and canceled_at is null;
end;
$$;

-- Confirmação de pagamento em dívida entre membros: só quem recebe.
-- (review_payment grava reviewed_by = quem está confirmando.)
create or replace function public.check_member_debt_confirmation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_creditor uuid;
begin
  if new.status = 'confirmed' and new.status is distinct from old.status then
    select creditor_user_id into v_creditor from public.debts where id = new.debt_id;
    if v_creditor is not null and new.reviewed_by is distinct from v_creditor then
      raise exception 'Somente quem recebe a dívida pode confirmar este pagamento.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger payment_member_confirmation
  before update on public.payments
  for each row execute function public.check_member_debt_confirmation();

revoke execute on function public.check_member_debt_confirmation() from public, anon, authenticated;
