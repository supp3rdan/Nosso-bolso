/**
 * Harness de testes de banco: roda as migrações reais em um PostgreSQL
 * embutido (PGlite, WASM), sem Docker. Simula o mínimo do Supabase:
 * esquema auth, auth.uid(), papéis anon/authenticated/service_role e os
 * privilégios padrão que o Supabase concede ao esquema public.
 */
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SUPABASE_SHIM = `
create schema auth;
create table auth.users (
  instance_id uuid,
  id uuid primary key default gen_random_uuid(),
  aud text, role text,
  email text unique,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb not null default '{}',
  confirmation_token text, recovery_token text, email_change text, email_change_token_new text,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create table auth.identities (
  id uuid primary key, user_id uuid references auth.users(id), provider_id text, identity_data jsonb,
  provider text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz
);
-- Stubs de pgcrypto (no Supabase real ficam no esquema "extensions").
create schema extensions;
create function extensions.gen_salt(text) returns text language sql as $$ select 'salt' $$;
create function extensions.crypt(text, text) returns text language sql as $$ select md5($1 || $2) $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;
-- Projetos Supabase recentes NÃO concedem acesso automático às tabelas novas
-- (só às funções). O harness imita esse cenário mais restritivo: as migrações
-- precisam conceder explicitamente tudo o que o app usa.
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

const MIGRATIONS_DIR = join(__dirname, "..", "..", "supabase", "migrations");

export async function createTestDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_SHIM);
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql") && !f.includes("storage")).sort();
  for (const f of files) {
    await db.exec(readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
  }
  return db;
}

export type Db = PGlite;

export const SEED_PATH = join(__dirname, "..", "..", "supabase", "seed.sql");

export async function createUser(db: Db, email: string, fullName: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, jsonb_build_object('full_name', $2::text)) returning id`,
    [email, fullName],
  );
  return r.rows[0].id;
}

/** Executa como um usuário autenticado (RLS ativo), dentro de uma transação. */
export async function asUser<T>(db: Db, userId: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ""]);
    return fn(tx);
  });
}

export async function asService<T>(db: Db, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role service_role`);
    return fn(tx);
  });
}

export async function rows<T = Record<string, unknown>>(tx: Transaction | Db, sql: string, params: unknown[] = []) {
  return (await tx.query<T>(sql, params)).rows;
}

export async function one<T = Record<string, unknown>>(tx: Transaction | Db, sql: string, params: unknown[] = []) {
  const r = await rows<T>(tx, sql, params);
  return r[0];
}
