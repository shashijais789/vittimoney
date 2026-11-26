-- VittiMoney encrypted sync schema — Postgres 15+ (Neon, Supabase, self-hosted).
-- Application rows contain ciphertext only. Nothing here stores plaintext money
-- data, names, notes, categories, file names, or analytics events.

create extension if not exists pgcrypto;

-- NOTE: `create table if not exists` never modifies a table that already
-- exists. The ciphertext CHECK constraints below apply only to fresh tables
-- created by this script. Legacy deployments must explicitly migrate (drop the
-- old permissive checks, add these bounds, then validate existing rows) before
-- relying on them. The API enforces canonical base64 on every write regardless.

-- Profile metadata. `iv`/`ct` are the encrypted profile record itself; only the
-- owner subject, timestamps and key version are queryable by the server.
create table if not exists public.profiles (
  id                uuid primary key,
  owner_uid         uuid not null,
  -- 12-byte AES-GCM nonce => 16 unpadded base64 chars.
  iv                text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  -- >=16 decoded bytes (the GCM tag) and <=5 MiB (~6990508 base64 chars).
  -- Canonical round-trip checking is enforced in server/validation.js.
  ct                text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version       smallint not null default 1 check (key_version between 1 and 255),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists profiles_owner_uid_uidx on public.profiles (owner_uid);
create index if not exists profiles_updated_at_idx on public.profiles (updated_at);

-- One opaque table per synced IndexedDB store. Kept separate so RLS,
-- retention and sync cursors stay predictable. Analytics stores and
-- categorisation rules are absent by design: they remain device-only, and the
-- API allowlist rejects `categoryRules` on push, pull and tombstone requests.
create table if not exists public.accounts (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.transactions (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.loans (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.goals (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.settings (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.calculator_runs (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.sips (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.budgets (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.holdings (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.documents (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.snapshots (
  id uuid primary key,
  profile_id uuid not null,
  owner_uid uuid not null,
  iv text not null check (char_length(iv) = 16 and iv ~ '^[A-Za-z0-9+/]{16}$'),
  ct text not null check (
    char_length(ct) between 24 and 6990508 and ct ~ '^[A-Za-z0-9+/]+={0,2}$'
  ),
  key_version smallint not null default 1 check (key_version between 1 and 255),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Sync cursor queries filter by owner and profile and sort by the full keyset
-- (updated_at, id) so rows sharing a timestamp are never skipped.
do $$
declare store text;
begin
  foreach store in array array[
    'accounts','transactions','loans','goals','settings','calculator_runs',
    'sips','budgets','holdings','documents','snapshots'
  ] loop
    execute format('create index if not exists %I on public.%I (profile_id, updated_at)',
      store || '_profile_updated_idx', store);
    execute format('create index if not exists %I on public.%I (owner_uid, updated_at)',
      store || '_owner_updated_idx', store);
    execute format('create index if not exists %I on public.%I (owner_uid, profile_id, updated_at, id)',
      store || '_sync_keyset_idx', store);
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
    'sips','budgets','holdings','documents','snapshots'
  ] loop
    execute format('drop trigger if exists %I on public.%I', store || '_touch', store);
    execute format('create trigger %I before update on public.%I for each row execute function public.vm_touch_updated_at()',
      store || '_touch', store);
  end loop;
end $$;

-- The static site never connects to Postgres. No browser/client role receives
-- table privileges: the reference API uses a dedicated NOLOGIN role with only
-- the statements its endpoints need. Analytics and rollup tables are never in
-- this allowlist, so a client role cannot reach them even if they are added to
-- schema public later.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'vittimoney_api') then
    create role vittimoney_api no login;
  end if;
  grant usage on schema public to vittimoney_api;
end $$;

-- Profile rows are created and read by the API, never updated or deleted there.
grant select, insert on public.profiles to vittimoney_api;

-- Record tables use a soft-delete UPDATE; no endpoint issues a hard DELETE.
grant select, insert, update on public.accounts to vittimoney_api;
grant select, insert, update on public.transactions to vittimoney_api;
grant select, insert, update on public.loans to vittimoney_api;
grant select, insert, update on public.goals to vittimoney_api;
grant select, insert, update on public.settings to vittimoney_api;
grant select, insert, update on public.calculator_runs to vittimoney_api;
grant select, insert, update on public.sips to vittimoney_api;
grant select, insert, update on public.budgets to vittimoney_api;
grant select, insert, update on public.holdings to vittimoney_api;
grant select, insert, update on public.documents to vittimoney_api;
grant select, insert, update on public.snapshots to vittimoney_api;

-- Supabase-only RLS is deliberately not enabled here. RLS policies are useful
-- only when tables are also exposed to Supabase's `authenticated` role; this
-- reference deployment exposes them solely through the API role above, which
-- scopes every query by owner_uid from the verified bearer token. Operators who
-- want direct PostgREST access must enable RLS, add owner policies and grant
-- privileges per table themselves — never a blanket `all tables` grant.
