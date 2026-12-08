-- =====================================================================
-- Operações (RPC). Cada função roda em uma única transação, confere
-- permissões no servidor e valida invariantes financeiras.
-- Erros usam mensagens em português, pensadas para chegar à interface.
-- =====================================================================

create or replace function public._require_user()
returns uuid language plpgsql stable set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then
    raise exception 'Faça login para continuar.' using errcode = '28000';
  end if;
  return v;
end;
$$;

create or replace function public._require_member(p_family_id uuid, p_admin boolean default false)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.family_members
    where family_id = p_family_id and user_id = auth.uid()
      and (not p_admin or role = 'admin')
  ) then
    if p_admin then
      raise exception 'Somente administradores da família podem fazer isso.' using errcode = '42501';
    end if;
    raise exception 'Família não encontrada ou sem acesso.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public._notify(
  p_user_id uuid, p_family_id uuid, p_kind text, p_title text, p_body text, p_link text, p_dedupe text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ok boolean;
begin
  select case p_kind
           when 'due_soon' then due_soon
           when 'overdue' then overdue
           when 'invitation' then invitations
           else payments end
    into v_ok
    from public.notification_preferences where user_id = p_user_id;
  if coalesce(v_ok, true) then
    insert into public.notifications (user_id, family_id, kind, title, body, link, dedupe_key)
    values (p_user_id, p_family_id, p_kind, p_title, p_body, p_link, p_dedupe)
    on conflict (dedupe_key) do nothing;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Famílias
-- ---------------------------------------------------------------------
create or replace function public.create_family(p_name text, p_timezone text default 'America/Sao_Paulo')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  v_id uuid;
begin
  if p_name is null or char_length(trim(p_name)) = 0 then
    raise exception 'Informe um nome para a família.' using errcode = '22023';
  end if;
  insert into public.families (name, timezone, created_by)
  values (trim(p_name), coalesce(nullif(p_timezone, ''), 'America/Sao_Paulo'), v_user)
  returning id into v_id;
  insert into public.family_members (family_id, user_id, role) values (v_id, v_user, 'admin');
  return v_id;
end;
$$;

create or replace function public.create_invitation(p_family_id uuid, p_email text default null, p_role text default 'member')
returns table (invitation_id uuid, token text)
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_email text := nullif(lower(trim(p_email)), '');
  v_id uuid;
  v_family_name text;
  v_invitee uuid;
begin
  perform public._require_member(p_family_id, true);
  if p_role not in ('admin', 'member') then
    raise exception 'Papel inválido.' using errcode = '22023';
  end if;
  if v_email is not null and exists (
    select 1 from public.family_members m join public.profiles p on p.id = m.user_id
    where m.family_id = p_family_id and p.email = v_email
  ) then
    raise exception 'Essa pessoa já faz parte da família.' using errcode = '23505';
  end if;

  insert into public.family_invitations (family_id, email, role, token_hash, invited_by)
  values (p_family_id, v_email, p_role, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_user)
  returning id into v_id;

  if v_email is not null then
    select name into v_family_name from public.families where id = p_family_id;
    select id into v_invitee from public.profiles where email = v_email and deleted_at is null;
    if v_invitee is not null then
      perform public._notify(v_invitee, null, 'invitation', 'Convite para família',
        format('Você foi convidado(a) para a família "%s".', v_family_name), '/familias', 'invitation:' || v_id);
    end if;
  end if;

  invitation_id := v_id;
  token := v_token;
  return next;
end;
$$;

-- Mostra o que o convite oferece (sem expor nada além do nome da família).
create or replace function public.get_invitation(p_token text)
returns table (family_name text, invited_by_name text, role text, status text, expired boolean, email text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_user();
  return query
    select f.name, p.full_name, i.role, i.status, i.expires_at < now(), i.email
    from public.family_invitations i
    join public.families f on f.id = i.family_id
    join public.profiles p on p.id = i.invited_by
    where i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
end;
$$;

create or replace function public._open_invitation(p_token text)
returns public.family_invitations language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.family_invitations;
begin
  select * into v_inv from public.family_invitations
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
   for update;
  if v_inv.id is null then
    raise exception 'Convite não encontrado. Peça um novo link a quem convidou você.' using errcode = 'P0002';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'Este convite já foi usado ou cancelado.' using errcode = '22023';
  end if;
  if v_inv.expires_at < now() then
    raise exception 'Este convite expirou. Peça um novo link a quem convidou você.' using errcode = '22023';
  end if;
  if v_inv.email is not null and v_inv.email <> public.current_user_email() then
    raise exception 'Este convite foi enviado para outro e-mail. Entre com a conta de %.', v_inv.email using errcode = '42501';
  end if;
  return v_inv;
end;
$$;

create or replace function public.accept_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  v_inv public.family_invitations := public._open_invitation(p_token);
begin
  if exists (select 1 from public.family_members where family_id = v_inv.family_id and user_id = v_user) then
    raise exception 'Você já faz parte desta família.' using errcode = '23505';
  end if;
  insert into public.family_members (family_id, user_id, role) values (v_inv.family_id, v_user, v_inv.role);
  update public.family_invitations
     set status = 'accepted', responded_by = v_user, responded_at = now()
   where id = v_inv.id;
  return v_inv.family_id;
end;
$$;

create or replace function public.decline_invitation(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  v_inv public.family_invitations := public._open_invitation(p_token);
begin
  update public.family_invitations
     set status = 'declined', responded_by = v_user, responded_at = now()
   where id = v_inv.id;
end;
$$;

-- Aceitar/recusar pela lista "Convites para você" (somente convites endereçados ao meu e-mail).
create or replace function public.respond_invitation_by_id(p_invitation_id uuid, p_accept boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  v_inv public.family_invitations;
begin
  select * into v_inv from public.family_invitations where id = p_invitation_id for update;
  if v_inv.id is null or v_inv.email is null or v_inv.email <> public.current_user_email() then
    raise exception 'Convite não encontrado.' using errcode = 'P0002';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'Este convite já foi usado ou cancelado.' using errcode = '22023';
  end if;
  if v_inv.expires_at < now() then
    raise exception 'Este convite expirou. Peça um novo a quem convidou você.' using errcode = '22023';
  end if;
  if p_accept then
    if exists (select 1 from public.family_members where family_id = v_inv.family_id and user_id = v_user) then
      raise exception 'Você já faz parte desta família.' using errcode = '23505';
    end if;
    insert into public.family_members (family_id, user_id, role) values (v_inv.family_id, v_user, v_inv.role);
  end if;
  update public.family_invitations
     set status = case when p_accept then 'accepted' else 'declined' end, responded_by = v_user, responded_at = now()
   where id = v_inv.id;
  return v_inv.family_id;
end;
$$;

create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_family uuid;
begin
  perform public._require_user();
  select family_id into v_family from public.family_invitations where id = p_invitation_id;
  perform public._require_member(v_family, true);
  update public.family_invitations set status = 'revoked', responded_by = auth.uid(), responded_at = now()
   where id = p_invitation_id and status = 'pending';
end;
$$;

create or replace function public._ensure_admin_remains(p_family_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.family_members where family_id = p_family_id)
     and not exists (select 1 from public.family_members where family_id = p_family_id and role = 'admin') then
    raise exception 'A família precisa de pelo menos um administrador.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.set_member_role(p_family_id uuid, p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public._require_user();
  perform public._require_member(p_family_id, true);
  if p_role not in ('admin', 'member') then
    raise exception 'Papel inválido.' using errcode = '22023';
  end if;
  update public.family_members set role = p_role where family_id = p_family_id and user_id = p_user_id;
  if not found then
    raise exception 'Membro não encontrado.' using errcode = 'P0002';
  end if;
  perform public._ensure_admin_remains(p_family_id);
end;
$$;

create or replace function public.remove_member(p_family_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
begin
  if p_user_id <> v_user then
    perform public._require_member(p_family_id, true);
  else
    perform public._require_member(p_family_id, false);
  end if;
  delete from public.family_members where family_id = p_family_id and user_id = p_user_id;
  perform public._ensure_admin_remains(p_family_id);
end;
$$;

-- ---------------------------------------------------------------------
-- Dívidas
-- ---------------------------------------------------------------------
-- p_debt (jsonb):
-- { family_id, description, category, principal_cents, charges_cents, creditor,
--   responsible_user_id, split_method, installment_count, periodicity, first_due_date, notes,
--   participants: [{ user_id, share_cents, percent_bp? }],
--   installments: [{ number, due_date, amount_cents }] }
-- A divisão e as parcelas são calculadas no servidor da aplicação (src/lib/domain)
-- e conferidas aqui: a soma precisa bater ao centavo.
create or replace function public._check_split(
  p_family_id uuid, p_total bigint, p_method text, p_participants jsonb
) returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_count int;
  v_distinct int;
  v_sum bigint;
  v_bp int;
  v_min bigint;
  v_max bigint;
begin
  if p_method not in ('equal', 'amount', 'percent') then
    raise exception 'Forma de divisão inválida.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_participants) <> 'array' or jsonb_array_length(p_participants) = 0 then
    raise exception 'Escolha pelo menos uma pessoa para dividir a dívida.' using errcode = '22023';
  end if;

  select count(*), count(distinct (x ->> 'user_id')), coalesce(sum((x ->> 'share_cents')::bigint), 0),
         sum((x ->> 'percent_bp')::int), min((x ->> 'share_cents')::bigint), max((x ->> 'share_cents')::bigint)
    into v_count, v_distinct, v_sum, v_bp, v_min, v_max
    from jsonb_array_elements(p_participants) x;

  if v_count <> v_distinct then
    raise exception 'A mesma pessoa aparece mais de uma vez na divisão.' using errcode = '22023';
  end if;
  if v_min < 0 then
    raise exception 'Nenhuma parte pode ser negativa.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_participants) x
    where not exists (select 1 from public.family_members m
                      where m.family_id = p_family_id and m.user_id = (x ->> 'user_id')::uuid)
  ) then
    raise exception 'Todas as pessoas da divisão precisam ser membros da família.' using errcode = '22023';
  end if;
  if v_sum <> p_total then
    raise exception 'A soma das partes (% centavos) não bate com o total (% centavos).', v_sum, p_total using errcode = '22023';
  end if;
  if p_method = 'percent' and coalesce(v_bp, 0) <> 10000 then
    raise exception 'Os percentuais precisam somar 100%%.' using errcode = '22023';
  end if;
  if p_method = 'equal' and v_max - v_min > 1 then
    raise exception 'Na divisão igualitária as partes só podem diferir em 1 centavo.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.create_debt(p_debt jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  v_family uuid := (p_debt ->> 'family_id')::uuid;
  v_principal bigint := (p_debt ->> 'principal_cents')::bigint;
  v_charges bigint := coalesce((p_debt ->> 'charges_cents')::bigint, 0);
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

  if not exists (select 1 from public.family_members
                  where family_id = v_family and user_id = (p_debt ->> 'responsible_user_id')::uuid) then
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
    family_id, description, category, principal_cents, charges_cents, creditor, responsible_user_id,
    split_method, installment_count, periodicity, first_due_date, notes, created_by
  ) values (
    v_family, trim(p_debt ->> 'description'), coalesce(nullif(p_debt ->> 'category', ''), 'outros'),
    v_principal, v_charges, nullif(trim(p_debt ->> 'creditor'), ''), (p_debt ->> 'responsible_user_id')::uuid,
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

create or replace function public._lock_debt(p_debt_id uuid)
returns public.debts language plpgsql security definer set search_path = '' as $$
declare
  v public.debts;
begin
  select * into v from public.debts where id = p_debt_id for update;
  if v.id is null or not public.is_family_member(v.family_id) then
    raise exception 'Dívida não encontrada ou sem acesso.' using errcode = '42501';
  end if;
  return v;
end;
$$;

create or replace function public._can_manage_debt(p_debt public.debts)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_family_admin(p_debt.family_id) or p_debt.created_by = auth.uid();
$$;

create or replace function public.update_debt_split(p_debt_id uuid, p_split_method text, p_participants jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_debt public.debts;
begin
  perform public._require_user();
  v_debt := public._lock_debt(p_debt_id);
  if not public._can_manage_debt(v_debt) then
    raise exception 'Somente quem criou a dívida ou um administrador pode alterar a divisão.' using errcode = '42501';
  end if;
  if v_debt.canceled_at is not null then
    raise exception 'Esta dívida foi cancelada.' using errcode = '22023';
  end if;
  perform public._check_split(v_debt.family_id, v_debt.principal_cents + v_debt.charges_cents, p_split_method, p_participants);

  -- Participantes não podem ser apagados (histórico): zera quem saiu e atualiza os demais.
  update public.debt_participants dp set share_cents = 0, percent_bp = case when p_split_method = 'percent' then 0 end
   where dp.debt_id = p_debt_id
     and not exists (select 1 from jsonb_array_elements(p_participants) x where (x ->> 'user_id')::uuid = dp.user_id);

  insert into public.debt_participants (debt_id, family_id, user_id, share_cents, percent_bp)
  select p_debt_id, v_debt.family_id, (x ->> 'user_id')::uuid, (x ->> 'share_cents')::bigint, (x ->> 'percent_bp')::int
    from jsonb_array_elements(p_participants) x
  on conflict (debt_id, user_id) do update
    set share_cents = excluded.share_cents, percent_bp = excluded.percent_bp;

  update public.debts set split_method = p_split_method where id = p_debt_id;
end;
$$;

create or replace function public.update_debt_details(
  p_debt_id uuid, p_description text, p_category text, p_creditor text, p_notes text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_debt public.debts;
begin
  perform public._require_user();
  v_debt := public._lock_debt(p_debt_id);
  if not public._can_manage_debt(v_debt) then
    raise exception 'Somente quem criou a dívida ou um administrador pode editá-la.' using errcode = '42501';
  end if;
  update public.debts
     set description = trim(p_description),
         category = coalesce(nullif(p_category, ''), 'outros'),
         creditor = nullif(trim(p_creditor), ''),
         notes = nullif(trim(p_notes), '')
   where id = p_debt_id;
end;
$$;

create or replace function public.cancel_debt(p_debt_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_debt public.debts;
begin
  perform public._require_user();
  v_debt := public._lock_debt(p_debt_id);
  if not public.is_family_admin(v_debt.family_id) then
    raise exception 'Somente administradores podem cancelar uma dívida.' using errcode = '42501';
  end if;
  if coalesce(char_length(trim(p_reason)), 0) < 3 then
    raise exception 'Explique o motivo do cancelamento.' using errcode = '22023';
  end if;
  update public.debts set canceled_at = now(), canceled_by = auth.uid(), cancel_reason = trim(p_reason)
   where id = p_debt_id and canceled_at is null;
end;
$$;

-- ---------------------------------------------------------------------
-- Pagamentos
-- ---------------------------------------------------------------------
create or replace function public._valid_paid(p_debt_id uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_cents), 0)::bigint from public.payments
   where debt_id = p_debt_id and status in ('registered', 'confirmed');
$$;

create or replace function public.register_payment(
  p_debt_id uuid, p_payer_id uuid, p_amount_cents bigint, p_paid_at date,
  p_installment_id uuid default null, p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  v_debt public.debts;
  v_remaining bigint;
  v_id uuid;
  v_payer_name text;
  r record;
begin
  v_debt := public._lock_debt(p_debt_id);  -- serializa pagamentos da mesma dívida
  if v_debt.canceled_at is not null then
    raise exception 'Esta dívida foi cancelada.' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Informe um valor maior que zero.' using errcode = '22023';
  end if;
  if p_paid_at is null or p_paid_at > current_date + 1 then
    raise exception 'A data do pagamento não pode estar no futuro.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.family_members where family_id = v_debt.family_id and user_id = p_payer_id) then
    raise exception 'Quem pagou precisa ser membro da família.' using errcode = '22023';
  end if;
  if p_installment_id is not null and not exists (
    select 1 from public.installments where id = p_installment_id and debt_id = p_debt_id
  ) then
    raise exception 'Parcela não pertence a esta dívida.' using errcode = '22023';
  end if;

  v_remaining := v_debt.principal_cents + v_debt.charges_cents - public._valid_paid(p_debt_id);
  if p_amount_cents > v_remaining then
    raise exception 'O valor é maior que o saldo restante (% centavos).', v_remaining using errcode = '22023';
  end if;

  insert into public.payments (family_id, debt_id, installment_id, payer_id, amount_cents, paid_at, note, created_by)
  values (v_debt.family_id, p_debt_id, p_installment_id, p_payer_id, p_amount_cents, p_paid_at, nullif(trim(p_note), ''), v_user)
  returning id into v_id;

  select full_name into v_payer_name from public.profiles where id = p_payer_id;
  for r in
    select distinct u from (
      select user_id as u from public.debt_participants where debt_id = p_debt_id and share_cents > 0
      union select v_debt.responsible_user_id
    ) s where u <> v_user
      and exists (select 1 from public.family_members m where m.family_id = v_debt.family_id and m.user_id = s.u)
  loop
    perform public._notify(r.u, v_debt.family_id, 'payment', 'Pagamento registrado',
      format('%s registrou um pagamento em "%s".', v_payer_name, v_debt.description),
      format('/f/%s/dividas/%s', v_debt.family_id, v_debt.id), 'payment:' || v_id || ':' || r.u);
  end loop;
  return v_id;
end;
$$;

create or replace function public.review_payment(p_payment_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  v_pay public.payments;
  v_debt public.debts;
  v_admin boolean;
  v_remaining bigint;
  v_label text;
begin
  select * into v_pay from public.payments where id = p_payment_id;
  if v_pay.id is null then
    raise exception 'Pagamento não encontrado ou sem acesso.' using errcode = '42501';
  end if;
  v_debt := public._lock_debt(v_pay.debt_id);
  select * into v_pay from public.payments where id = p_payment_id for update;
  v_admin := public.is_family_admin(v_debt.family_id);

  if p_status = 'confirmed' then
    if v_pay.status not in ('registered', 'disputed') then
      raise exception 'Este pagamento não pode ser confirmado na situação atual.' using errcode = '22023';
    end if;
    if not v_admin and (v_user in (v_pay.payer_id, v_pay.created_by) or v_user <> v_debt.responsible_user_id) then
      raise exception 'A confirmação deve ser feita pela pessoa responsável pela dívida (que não seja quem pagou) ou por um administrador.' using errcode = '42501';
    end if;
  elsif p_status = 'disputed' then
    if v_pay.status not in ('registered', 'confirmed') then
      raise exception 'Este pagamento não pode ser contestado na situação atual.' using errcode = '22023';
    end if;
    if v_user = v_pay.created_by then
      raise exception 'Você mesmo registrou este pagamento. Para corrigir, peça um estorno a um administrador.' using errcode = '42501';
    end if;
    if coalesce(char_length(trim(p_note)), 0) < 3 then
      raise exception 'Explique o motivo da contestação.' using errcode = '22023';
    end if;
  elsif p_status = 'reversed' then
    if not v_admin then
      raise exception 'Somente administradores podem estornar pagamentos.' using errcode = '42501';
    end if;
    if v_pay.status = 'reversed' then
      raise exception 'Este pagamento já foi estornado.' using errcode = '22023';
    end if;
    if coalesce(char_length(trim(p_note)), 0) < 3 then
      raise exception 'Explique o motivo do estorno.' using errcode = '22023';
    end if;
  else
    raise exception 'Situação inválida.' using errcode = '22023';
  end if;

  -- Voltar a contar no saldo (contestado -> confirmado) não pode ultrapassar o total.
  if p_status = 'confirmed' and v_pay.status = 'disputed' then
    v_remaining := v_debt.principal_cents + v_debt.charges_cents - public._valid_paid(v_debt.id);
    if v_pay.amount_cents > v_remaining then
      raise exception 'Confirmar este pagamento ultrapassaria o total da dívida.' using errcode = '22023';
    end if;
  end if;

  update public.payments
     set status = p_status, reviewed_by = v_user, reviewed_at = now(), review_note = nullif(trim(p_note), '')
   where id = p_payment_id;

  v_label := case p_status when 'confirmed' then 'confirmado' when 'disputed' then 'contestado' else 'estornado' end;
  if v_pay.created_by <> v_user then
    perform public._notify(v_pay.created_by, v_debt.family_id, 'payment_review', 'Pagamento ' || v_label,
      format('Seu pagamento em "%s" foi %s.', v_debt.description, v_label),
      format('/f/%s/dividas/%s', v_debt.family_id, v_debt.id), 'review:' || p_payment_id || ':' || p_status || ':' || now());
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Notificações de vencimento (executada pelo cron com a chave de serviço)
-- p_today nulo = "hoje" no fuso horário de cada família.
-- ---------------------------------------------------------------------
create or replace function public.generate_due_notifications(p_today date default null)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_count int := 0;
  r record;
begin
  for r in
    with inst as (
      select i.*, d.description, d.responsible_user_id, f.timezone,
             coalesce(p_today, (now() at time zone f.timezone)::date) as today,
             sum(i.amount_cents) over (partition by i.debt_id order by i.number) as cumulative,
             public._valid_paid(i.debt_id) as paid
        from public.installments i
        join public.debts d on d.id = i.debt_id and d.canceled_at is null
        join public.families f on f.id = d.family_id
    ),
    unpaid as (
      select * from inst where cumulative > paid
    ),
    recipients as (
      select u.*, x.user_id
        from unpaid u
        cross join lateral (
          select dp.user_id from public.debt_participants dp where dp.debt_id = u.debt_id and dp.share_cents > 0
          union select u.responsible_user_id
        ) x
        join public.family_members m on m.family_id = u.family_id and m.user_id = x.user_id
        left join public.notification_preferences np on np.user_id = x.user_id
       where (u.due_date < u.today)
          or (u.due_date between u.today and u.today + coalesce(np.days_before_due, 3))
    )
    select * from recipients
  loop
    if r.due_date < r.today then
      perform public._notify(r.user_id, r.family_id, 'overdue', 'Parcela atrasada',
        format('A parcela %s de "%s" venceu em %s.', r.number, r.description, to_char(r.due_date, 'DD/MM/YYYY')),
        format('/f/%s/dividas/%s', r.family_id, r.debt_id), 'overdue:' || r.id || ':' || r.user_id);
    else
      perform public._notify(r.user_id, r.family_id, 'due_soon', 'Vencimento próximo',
        format('A parcela %s de "%s" vence em %s.', r.number, r.description, to_char(r.due_date, 'DD/MM/YYYY')),
        format('/f/%s/dividas/%s', r.family_id, r.debt_id), 'due:' || r.id || ':' || r.user_id);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------
-- LGPD: anonimização da conta (a remoção do login é feita pelo servidor
-- da aplicação com a chave de serviço, logo depois desta função).
-- ---------------------------------------------------------------------
create or replace function public.anonymize_my_account()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := public._require_user();
  r record;
begin
  -- Se eu for o único administrador de uma família com outras pessoas, promove o membro mais antigo.
  for r in select family_id from public.family_members where user_id = v_user and role = 'admin' loop
    if not exists (select 1 from public.family_members where family_id = r.family_id and role = 'admin' and user_id <> v_user) then
      update public.family_members set role = 'admin'
       where (family_id, user_id) = (
         select family_id, user_id from public.family_members
          where family_id = r.family_id and user_id <> v_user order by joined_at limit 1);
    end if;
  end loop;

  delete from public.family_members where user_id = v_user;
  update public.family_invitations set status = 'revoked' where invited_by = v_user and status = 'pending';
  delete from public.notifications where user_id = v_user;
  delete from public.notification_preferences where user_id = v_user;
  update public.profiles
     set full_name = 'Pessoa removida', email = null, deleted_at = now()
   where id = v_user;
end;
$$;

-- ---------------------------------------------------------------------
-- Permissões das funções
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_family_member(uuid), public.is_family_admin(uuid), public.shares_family_with(uuid), public.current_user_email(),
  public.create_family(text, text), public.create_invitation(uuid, text, text), public.get_invitation(text),
  public.accept_invitation(text), public.decline_invitation(text), public.revoke_invitation(uuid),
  public.respond_invitation_by_id(uuid, boolean),
  public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid),
  public.create_debt(jsonb), public.update_debt_split(uuid, text, jsonb),
  public.update_debt_details(uuid, text, text, text, text), public.cancel_debt(uuid, text),
  public.register_payment(uuid, uuid, bigint, date, uuid, text), public.review_payment(uuid, text, text),
  public.anonymize_my_account()
to authenticated;
revoke execute on function public.generate_due_notifications(date) from authenticated;
grant execute on function public.generate_due_notifications(date) to service_role;
