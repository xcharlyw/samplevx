-- Issue #197: MCP project drafts can hold a whole project (the app's Project JSON). Idempotent. Same as the end of supabase/mcp.sql.
alter table public.mcp_project_drafts add column if not exists data jsonb;
alter table public.mcp_project_drafts add column if not exists updated_at timestamptz not null default now();

-- Issue #197: the app reads the signed-in user's own drafts through two functions (auth.uid(), never a parameter), so the table stays closed to the app's keys.
-- mcp_drafts_list: drafts that hold a whole project; mcp_draft_take: the same one (data), optionally deleted after the app saved it.
create or replace function public.mcp_drafts_list()
returns table (id uuid, name text, bpm int, created_at timestamptz, updated_at timestamptz, data jsonb)
language sql security definer set search_path = public as $$
  select d.id, d.name, d.bpm, d.created_at, d.updated_at, d.data
  from public.mcp_project_drafts d
  where d.user_id = auth.uid() and d.data is not null
  order by d.updated_at desc limit 50;
$$;
revoke all on function public.mcp_drafts_list() from public, anon;
grant execute on function public.mcp_drafts_list() to authenticated;

create or replace function public.mcp_draft_remove(p_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.mcp_project_drafts where id = p_id and user_id = auth.uid();
$$;
revoke all on function public.mcp_draft_remove(uuid) from public, anon;
grant execute on function public.mcp_draft_remove(uuid) to authenticated;
