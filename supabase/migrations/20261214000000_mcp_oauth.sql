-- SampleVX MCP connector, per-user OAuth (issue #195). Run once in the Supabase SQL editor. Idempotent (safe to run again).
-- Same content as supabase/migrations/20261214000000_mcp_oauth.sql: use ONE of the two (the migration with `supabase db push`,
-- or this file in the SQL editor). Written and read only by the Edge Functions `mcp-oauth` and `mcp` (service role).
-- RLS is on with NO policy and every right is revoked from anon / authenticated, so the app's own keys can not read or write these tables.
-- Only hashes of codes and refresh tokens are stored, never the tokens.

create table if not exists public.mcp_oauth_clients (
  client_id uuid primary key default gen_random_uuid(),
  client_name text not null default 'MCP client' check (char_length(client_name) <= 100),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 5),
  created_at timestamptz not null default now()
);

-- One grant = one user said yes to one client with a scope. Revoking it ends every token of it.
create table if not exists public.mcp_oauth_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id uuid not null references public.mcp_oauth_clients (client_id) on delete cascade,
  scope text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists mcp_oauth_grants_user_idx on public.mcp_oauth_grants (user_id);

-- Authorization codes: single use (used_at), 2 minutes.
create table if not exists public.mcp_oauth_codes (
  code_hash text primary key,
  grant_id uuid not null references public.mcp_oauth_grants (id) on delete cascade,
  client_id uuid not null references public.mcp_oauth_clients (client_id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mcp_oauth_codes_grant_idx on public.mcp_oauth_codes (grant_id);

-- Refresh tokens: rotating. A used one that comes back = reuse = the grant is revoked.
create table if not exists public.mcp_oauth_refresh_tokens (
  token_hash text primary key,
  grant_id uuid not null references public.mcp_oauth_grants (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mcp_oauth_refresh_grant_idx on public.mcp_oauth_refresh_tokens (grant_id);

alter table public.mcp_oauth_clients enable row level security;
alter table public.mcp_oauth_grants enable row level security;
alter table public.mcp_oauth_codes enable row level security;
alter table public.mcp_oauth_refresh_tokens enable row level security;
revoke all on public.mcp_oauth_clients, public.mcp_oauth_grants, public.mcp_oauth_codes, public.mcp_oauth_refresh_tokens from anon, authenticated;
