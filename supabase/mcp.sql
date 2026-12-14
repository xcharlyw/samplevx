-- SampleVX MCP connector v1 (issue #189). Run once in the Supabase SQL editor. Idempotent.
-- Project drafts made through the MCP connector. Written and read only by the Edge Function `mcp` (service role);
-- RLS is on with no policy, so the app's own keys can not touch it.
create table if not exists public.mcp_project_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  name_key text not null,
  bpm int not null default 150 check (bpm between 40 and 250),
  created_at timestamptz not null default now(),
  unique (user_id, name_key)
);
alter table public.mcp_project_drafts enable row level security;
revoke all on public.mcp_project_drafts from anon, authenticated;

-- Issue #197: the draft can hold a whole project (the app's Project JSON: tracks, MIDI clips, notes) built through the MCP tools.
alter table public.mcp_project_drafts add column if not exists data jsonb;
alter table public.mcp_project_drafts add column if not exists updated_at timestamptz not null default now();
