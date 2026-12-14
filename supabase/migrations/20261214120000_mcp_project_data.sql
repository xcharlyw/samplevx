-- Issue #197: MCP project drafts can hold a whole project (the app's Project JSON). Idempotent. Same as the end of supabase/mcp.sql.
alter table public.mcp_project_drafts add column if not exists data jsonb;
alter table public.mcp_project_drafts add column if not exists updated_at timestamptz not null default now();
