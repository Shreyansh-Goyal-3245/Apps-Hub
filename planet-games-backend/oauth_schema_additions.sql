-- Non-destructive OAuth 2.0 PKCE additions for Planet Games (oozcqaftxxbduifyxqpo.supabase.co).
-- Does NOT modify, reset, or drop any existing Planet Games tables.

create table if not exists public.pg_oauth_clients (
  client_id text primary key,
  client_name text not null,
  client_secret_hash text,
  redirect_uris text[] not null default '{}',
  allowed_scopes text[] not null default array['profile:read', 'games:read'],
  created_at timestamptz not null default now()
);

create table if not exists public.pg_oauth_codes (
  code_hash text primary key,
  client_id text not null references public.pg_oauth_clients(client_id) on delete cascade,
  user_id uuid not null,
  redirect_uri text not null,
  scopes text[] not null,
  code_challenge text not null,
  code_challenge_method text not null check (code_challenge_method = 'S256'),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.pg_oauth_tokens (
  token_id uuid primary key default gen_random_uuid(),
  client_id text not null references public.pg_oauth_clients(client_id) on delete cascade,
  user_id uuid not null,
  access_token_hash text not null unique,
  refresh_token_hash text unique,
  scopes text[] not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.pg_oauth_clients enable row level security;
alter table public.pg_oauth_codes enable row level security;
alter table public.pg_oauth_tokens enable row level security;
