-- =====================================================================
-- Finanças em Família — esquema principal
-- Valores monetários SEMPRE em centavos (bigint). Nunca float.
-- Escrita em tabelas financeiras somente por funções (RPC) transacionais;
-- leitura protegida por Row Level Security (RLS).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Perfis
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key,               -- = auth.users.id (sem cascade: histórico financeiro é preservado)
  full_name   text not null check (char_length(full_name) between 1 and 120),
  email       text,
  timezone    text not null default 'America/Sao_Paulo' check (char_length(timezone) <= 64),
  deleted_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Cria o perfil automaticamente quando um usuário se cadastra no Supabase Auth.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)),
    lower(new.email)
  )
  on conflict (id) do nothing;

  insert into public.notification_preferences (user_id) values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Famílias e membros
-- ---------------------------------------------------------------------
create table public.families (
  id                         uuid primary key default gen_random_uuid(),
  name                       text not null check (char_length(trim(name)) between 1 and 80),
  timezone                   text not null default 'America/Sao_Paulo',
  insights_enabled           boolean not null default true,   -- sugestões automáticas (podem ser desligadas pelo administrador)
  created_by                 uuid not null references public.profiles(id),
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);

create table public.family_members (
  family_id  uuid not null references public.families(id) on delete restrict,
  user_id    uuid not null references public.profiles(id) on delete restrict,
  role       text not null default 'member' check (role in ('admin', 'member')),
  joined_at  timestamptz not null default now(),
  primary key (family_id, user_id)
);
create index family_members_user_idx on public.family_members (user_id);

create table public.family_invitations (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null references public.families(id) on delete restrict,
  email        text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),  -- null = convite por link
  role         text not null default 'member' check (role in ('admin', 'member')),
  token_hash   text not null unique,     -- sha256 do token; o token em si nunca é armazenado
  status       text not null default 'pending'
               check (status in ('pending', 'accepted', 'declined', 'revoked')),
  invited_by   uuid not null references public.profiles(id),
  expires_at   timestamptz not null default now() + interval '7 days',
  responded_by uuid references public.profiles(id),
  responded_at timestamptz,
  created_at   timestamptz not null default now()
);
create index family_invitations_family_idx on public.family_invitations (family_id, status);
create index family_invitations_email_idx on public.family_invitations (lower(email)) where status = 'pending';

-- ---------------------------------------------------------------------
-- Dívidas, participantes, parcelas, pagamentos
-- ---------------------------------------------------------------------
create table public.debts (
  id                    uuid primary key default gen_random_uuid(),
  family_id             uuid not null references public.families(id) on delete restrict,
  description           text not null check (char_length(trim(description)) between 1 and 140),
  category              text not null default 'outros' check (char_length(category) between 1 and 40),
  principal_cents       bigint not null check (principal_cents > 0 and principal_cents <= 100000000000),
  charges_cents         bigint not null default 0 check (charges_cents >= 0 and charges_cents <= 100000000000),
  currency              char(3) not null default 'BRL' check (currency = 'BRL'),
  creditor              text check (creditor is null or char_length(creditor) <= 120),
  responsible_user_id   uuid not null references public.profiles(id),
  split_method          text not null check (split_method in ('equal', 'amount', 'percent')),
  installment_count     int  not null check (installment_count between 1 and 360),
  periodicity           text not null check (periodicity in ('once', 'weekly', 'biweekly', 'monthly', 'yearly')),
  first_due_date        date not null,
  notes                 text check (notes is null or char_length(notes) <= 2000),
  created_by            uuid not null references public.profiles(id),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  canceled_at           timestamptz,
  canceled_by           uuid references public.profiles(id),
  cancel_reason         text,
  check (periodicity <> 'once' or installment_count = 1)
);
create index debts_family_idx on public.debts (family_id, created_at desc);
create index debts_family_category_idx on public.debts (family_id, category);

create table public.debt_participants (
  debt_id      uuid not null references public.debts(id) on delete restrict,
  family_id    uuid not null references public.families(id) on delete restrict,
  user_id      uuid not null references public.profiles(id),
  share_cents  bigint not null check (share_cents >= 0),
  percent_bp   int check (percent_bp is null or percent_bp between 0 and 10000), -- pontos-base (10000 = 100%)
  primary key (debt_id, user_id)
);
create index debt_participants_user_idx on public.debt_participants (family_id, user_id);

create table public.installments (
  id            uuid primary key default gen_random_uuid(),
  debt_id       uuid not null references public.debts(id) on delete restrict,
  family_id     uuid not null references public.families(id) on delete restrict,
  number        int  not null check (number >= 1),
  due_date      date not null,
  amount_cents  bigint not null check (amount_cents > 0),
  unique (debt_id, number)
);
create index installments_family_due_idx on public.installments (family_id, due_date);

create table public.payments (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references public.families(id) on delete restrict,
  debt_id         uuid not null references public.debts(id) on delete restrict,
  installment_id  uuid references public.installments(id) on delete restrict,
  payer_id        uuid not null references public.profiles(id),
  amount_cents    bigint not null check (amount_cents > 0),
  paid_at         date not null,
  -- registered: lançado, conta no saldo | confirmed: conferido por outra pessoa
  -- disputed: contestado, NÃO conta no saldo | reversed: estornado, NÃO conta no saldo
  status          text not null default 'registered'
                  check (status in ('registered', 'confirmed', 'disputed', 'reversed')),
  note            text check (note is null or char_length(note) <= 500),
  created_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now(),
  reviewed_by     uuid references public.profiles(id),
  reviewed_at     timestamptz,
  review_note     text check (review_note is null or char_length(review_note) <= 500)
);
create index payments_debt_idx on public.payments (debt_id, status);
create index payments_family_paid_idx on public.payments (family_id, paid_at desc);

create table public.debt_attachments (
  id            uuid primary key default gen_random_uuid(),
  debt_id       uuid not null references public.debts(id) on delete restrict,
  family_id     uuid not null references public.families(id) on delete restrict,
  storage_path  text not null unique,  -- <family_id>/<debt_id>/<arquivo> no bucket "debt-attachments"
  file_name     text not null check (char_length(file_name) <= 200),
  uploaded_by   uuid not null references public.profiles(id),
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Auditoria (somente inserção via gatilhos; ninguém altera ou apaga)
-- ---------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  family_id   uuid,
  actor_id    uuid,
  entity      text not null,
  entity_id   text not null,
  action      text not null,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index audit_log_family_idx on public.audit_log (family_id, created_at desc);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);

-- ---------------------------------------------------------------------
-- Notificações
-- ---------------------------------------------------------------------
create table public.notification_preferences (
  user_id          uuid primary key references public.profiles(id),
  due_soon         boolean not null default true,
  overdue          boolean not null default true,
  invitations      boolean not null default true,
  payments         boolean not null default true,
  email_enabled    boolean not null default false,
  days_before_due  int not null default 3 check (days_before_due between 0 and 30),
  updated_at       timestamptz not null default now()
);

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id),
  family_id   uuid references public.families(id),
  kind        text not null check (kind in ('due_soon', 'overdue', 'invitation', 'payment', 'payment_review')),
  title       text not null,
  body        text not null,
  link        text,
  dedupe_key  text unique,
  read_at     timestamptz,
  emailed_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- Agora que notification_preferences existe, ligamos o gatilho de cadastro.
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Visões de saldo (security_invoker: respeitam o RLS de quem consulta)
-- ---------------------------------------------------------------------
create view public.debt_balances with (security_invoker = true) as
select
  d.id as debt_id,
  d.family_id,
  d.principal_cents + d.charges_cents as amount_cents,
  coalesce(sum(p.amount_cents) filter (where p.status in ('registered', 'confirmed')), 0)::bigint as paid_cents,
  coalesce(sum(p.amount_cents) filter (where p.status = 'disputed'), 0)::bigint as disputed_cents
from public.debts d
left join public.payments p on p.debt_id = d.id
group by d.id;

create view public.participant_balances with (security_invoker = true) as
select
  dp.debt_id,
  dp.family_id,
  dp.user_id,
  dp.share_cents,
  coalesce(sum(p.amount_cents) filter (where p.status in ('registered', 'confirmed')), 0)::bigint as paid_cents
from public.debt_participants dp
left join public.payments p on p.debt_id = dp.debt_id and p.payer_id = dp.user_id
group by dp.debt_id, dp.family_id, dp.user_id, dp.share_cents;
