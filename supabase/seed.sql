-- =====================================================================
-- DADOS FICTÍCIOS DE DEMONSTRAÇÃO — somente para ambiente local/desenvolvimento.
-- Pessoas, valores e credores são inventados. NÃO rode em produção.
--
-- Logins de exemplo (senha de todos: Exemplo123):
--   ana.exemplo@exemplo.com   (administradora)
--   bruno.exemplo@exemplo.com
--   carla.exemplo@exemplo.com
-- =====================================================================

do $$
declare
  v_ana   uuid := '00000000-0000-4000-a000-00000000a0a1';
  v_bruno uuid := '00000000-0000-4000-a000-00000000b0b2';
  v_carla uuid := '00000000-0000-4000-a000-00000000c0c3';
  v_family uuid;
  v_token text;
  v_debt uuid;
  v_today date := current_date;
  v_first date;
begin
  if exists (select 1 from auth.users where id = v_ana) then
    raise notice 'Dados de exemplo já existem; nada a fazer.';
    return;
  end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change, email_change_token_new)
  select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
         extensions.crypt('Exemplo123', extensions.gen_salt('bf')), now(),
         '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', u.name), now(), now(),
         '', '', '', ''
    from (values (v_ana, 'ana.exemplo@exemplo.com', 'Ana (exemplo)'),
                 (v_bruno, 'bruno.exemplo@exemplo.com', 'Bruno (exemplo)'),
                 (v_carla, 'carla.exemplo@exemplo.com', 'Carla (exemplo)')) as u(id, email, name);

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select gen_random_uuid(), u.id, u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email), 'email', now(), now(), now()
    from auth.users u where u.id in (v_ana, v_bruno, v_carla);

  -- A partir daqui tudo passa pelas mesmas funções que o app usa (mesmas validações e auditoria).
  perform set_config('request.jwt.claim.sub', v_ana::text, true);
  v_family := public.create_family('Família Exemplo (dados fictícios)');

  select token into v_token from public.create_invitation(v_family, 'bruno.exemplo@exemplo.com', 'member');
  perform set_config('request.jwt.claim.sub', v_bruno::text, true);
  perform public.accept_invitation(v_token);

  perform set_config('request.jwt.claim.sub', v_ana::text, true);
  select token into v_token from public.create_invitation(v_family, null, 'member');
  perform set_config('request.jwt.claim.sub', v_carla::text, true);
  perform public.accept_invitation(v_token);

  -- 1) Conserto do carro: R$ 1.200,00 em 3x mensais, partes iguais. Começou há 2 meses.
  perform set_config('request.jwt.claim.sub', v_ana::text, true);
  v_first := (date_trunc('month', v_today) - interval '2 months')::date + 9;
  v_debt := public.create_debt(jsonb_build_object(
    'family_id', v_family, 'description', 'Conserto do carro (exemplo)', 'category', 'transporte',
    'principal_cents', 120000, 'charges_cents', 0, 'creditor', 'Oficina Fictícia Ltda.',
    'responsible_user_id', v_ana, 'split_method', 'equal', 'installment_count', 3, 'periodicity', 'monthly',
    'participants', jsonb_build_array(
      jsonb_build_object('user_id', v_ana, 'share_cents', 40000),
      jsonb_build_object('user_id', v_bruno, 'share_cents', 40000),
      jsonb_build_object('user_id', v_carla, 'share_cents', 40000)),
    'installments', jsonb_build_array(
      jsonb_build_object('number', 1, 'due_date', v_first, 'amount_cents', 40000),
      jsonb_build_object('number', 2, 'due_date', (v_first + interval '1 month')::date, 'amount_cents', 40000),
      jsonb_build_object('number', 3, 'due_date', (v_first + interval '2 months')::date, 'amount_cents', 40000))));
  perform public.register_payment(v_debt, v_bruno, 40000, v_first - 1, null, 'Pix (exemplo)');
  perform set_config('request.jwt.claim.sub', v_bruno::text, true);
  perform public.register_payment(v_debt, v_carla, 15000, (v_first + interval '1 month')::date, null, 'Pagamento parcial (exemplo)');
  perform set_config('request.jwt.claim.sub', v_ana::text, true);
  perform public.review_payment(id, 'confirmed', null) from public.payments where debt_id = v_debt and created_by = v_bruno;
  set local session_replication_role = replica;
  update public.debts set created_at = v_first - 5 where id = v_debt;
  set local session_replication_role = origin;

  -- 2) Notebook escolar: R$ 3.000,00 + R$ 90,00 de juros, 10x, 60% / 40%.
  v_first := (date_trunc('month', v_today))::date + 14;
  v_debt := public.create_debt(jsonb_build_object(
    'family_id', v_family, 'description', 'Notebook para a escola (exemplo)', 'category', 'educacao',
    'principal_cents', 300000, 'charges_cents', 9000, 'creditor', 'Loja Exemplo',
    'responsible_user_id', v_bruno, 'split_method', 'percent', 'installment_count', 10, 'periodicity', 'monthly',
    'participants', jsonb_build_array(
      jsonb_build_object('user_id', v_ana, 'share_cents', 185400, 'percent_bp', 6000),
      jsonb_build_object('user_id', v_bruno, 'share_cents', 123600, 'percent_bp', 4000)),
    'installments', (select jsonb_agg(jsonb_build_object('number', g, 'due_date', (v_first + make_interval(months => g - 1))::date, 'amount_cents', 30900) order by g)
                       from generate_series(1, 10) g)));

  -- 3) Conta de luz: pagamento único, venceu há 3 dias (aparece como atrasada).
  v_debt := public.create_debt(jsonb_build_object(
    'family_id', v_family, 'description', 'Conta de luz (exemplo)', 'category', 'contas',
    'principal_cents', 28990, 'charges_cents', 0, 'responsible_user_id', v_carla,
    'split_method', 'equal', 'installment_count', 1, 'periodicity', 'once',
    'participants', jsonb_build_array(
      jsonb_build_object('user_id', v_ana, 'share_cents', 9664),
      jsonb_build_object('user_id', v_bruno, 'share_cents', 9663),
      jsonb_build_object('user_id', v_carla, 'share_cents', 9663)),
    'installments', jsonb_build_array(jsonb_build_object('number', 1, 'due_date', v_today - 3, 'amount_cents', 28990))));

  -- 4) Mercado do mês passado: já pago.
  v_first := (date_trunc('month', v_today) - interval '1 month')::date + 4;
  v_debt := public.create_debt(jsonb_build_object(
    'family_id', v_family, 'description', 'Mercado do mês (exemplo)', 'category', 'mercado',
    'principal_cents', 85000, 'charges_cents', 0, 'responsible_user_id', v_ana,
    'split_method', 'amount', 'installment_count', 1, 'periodicity', 'once',
    'participants', jsonb_build_array(
      jsonb_build_object('user_id', v_ana, 'share_cents', 50000),
      jsonb_build_object('user_id', v_bruno, 'share_cents', 35000)),
    'installments', jsonb_build_array(jsonb_build_object('number', 1, 'due_date', v_first, 'amount_cents', 85000))));
  perform public.register_payment(v_debt, v_ana, 85000, v_first, null, 'Cartão (exemplo)');
  set local session_replication_role = replica;
  update public.debts set created_at = v_first - 1 where id = v_debt;
  set local session_replication_role = origin;

  raise notice 'Dados fictícios criados: família %', v_family;
end;
$$;
