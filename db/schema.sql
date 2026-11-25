-- VittiMoney encrypted sync schema — Postgres 15+ (Neon, Supabase, self-hosted).
-- Application rows contain ciphertext only. Nothing here stores plaintext money
-- data, names, notes, categories, file names, or analytics events.

create extension if not exists pgcrypto;

-- Profile metadata. `iv`/`ct` are the encrypted profile record itself; only the
-- owner subject, timestamps and key version are queryable by the server.
create table if not exists public.profiles (
  id                uuid primary key,
  owner_uid         uuid not null,
  iv                text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct                text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version       smallint not null default 1 check (key_version between 1 and 255),
  verify_token_hash text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists profiles_owner_uid_uidx on public.profiles (owner_uid);
create index if not exists profiles_updated_at_idx on public.profiles (updated_at);

-- One opaque table per encrypted IndexedDB store. Kept separate so RLS,
-- retention and sync cursors stay predictable. Analytics stores are absent by
-- design: they remain device-only until a separately consented phase is built.
create table if not exists public.accounts (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.transactions (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.loans (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.goals (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.settings (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.calculator_runs (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.sips (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.budgets (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.holdings (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.documents (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.snapshots (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.category_rules (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (iv ~ '^[A-Za-z0-9+/]+={0,2}$'),
  ct text not null check (ct ~ '^[A-Za-z0-9+/]+={0,2}$'),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Sync cursor queries always filter by profile and sort by updated_at.
do $$
declare store text;
begin
  foreach store in array array[
    'accounts','transactions','loans','goals','settings','calculator_runs',
    'sips','budgets','holdings','documents','snapshots','category_rules'
  ] loop
    execute format('create index if not exists %I on public.%I (profile_id, updated_at)',
      store || '_profile_updated_idx', store);
    execute format('create index if not exists %I on public.%I (owner_uid, updated_at)',
      store || '_owner_updated_idx', store);
  end loop;
end $$;

-- Keep updated_at honest for direct SQL/Supabase REST writes. The reference API
-- also sets it explicitly on every mutation.
create or replace function public.vm_touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

do $$
declare store text;
begin
  foreach store in array array[
    'profiles','accounts','transactions','loans','goals','settings','calculator_runs',
    'sips','budgets','holdings','documents','snapshots','category_rules'
  ] loop
    execute format('drop trigger if exists %I on public.%I', store || '_touch', store);
    execute format('create trigger %I before update on public.%I for each row execute function public.vm_touch_updated_at()',
      store || '_touch', store);
  end loop;
end $$;

-- Supabase-only RLS. On plain Postgres `auth.uid()` does not exist, so this
-- block is skipped. The reference API verifies the bearer token itself and
-- always scopes queries by owner_uid from that verified subject.
do $$
declare store text;
begin
  if to_regprocedure('auth.uid()') is not null then
    foreach store in array array[
      'profiles','accounts','transactions','loans','goals','settings','calculator_runs',
      'sips','budgets','holdings','documents','snapshots','category_rules'
    ] loop
      execute format('alter table public.%I enable row level security', store);
      execute format('drop policy if exists %I on public.%I', store || '_owner', store);
      execute format(
        'create policy %I on public.%I for all to authenticated ' ||
        'using (owner_uid = auth.uid()) with check (owner_uid = auth.uid())',
        store || '_owner', store
      );
    end loop;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant usage on schema public to authenticated;
    grant select, insert, update, delete on all tables in schema public to authenticated;
  end if;
end $$;
