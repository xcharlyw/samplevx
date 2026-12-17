-- SampleVX in-app account deletion (issue #216). Run ONCE in the Supabase SQL editor (idempotent).
-- Same content as supabase/migrations/20261217000000_delete_account.sql: use ONE of the two.
--
-- `delete_my_account()` deletes the CALLING user (auth.uid()) and nothing else. It needs no service-role key in the app:
-- the function is security definer and only ever touches rows of auth.uid(). Deleting the auth.users row cascades to every
-- table that references it with `on delete cascade` (profiles, follows, room_members, messages, community_samples, ...).
-- Tables WITHOUT such a cascade, and storage files, are removed explicitly below.
-- CHECK before running: list foreign keys to auth.users that are NOT cascade:
--   select conrelid::regclass, conname, confdeltype from pg_constraint
--   where confrelid = 'auth.users'::regclass and confdeltype <> 'c';
-- Add a delete for each hit (and each table with a bare user id column) to the function.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;

  -- Files the user uploaded (community samples, avatar, pack files they own are NOT touched: packs are server-written).
  delete from storage.objects
   where bucket_id in ('community', 'avatars') and (storage.foldername(name))[1] = uid::text;

  -- Rows that may not cascade (ignored when the table does not exist in this project).
  begin delete from public.plugin_tokens where user_id = uid; exception when undefined_table then null; end;
  begin delete from public.ableton_templates where user_id = uid; exception when undefined_table then null; end;
  begin delete from public.ableton_inbox where user_id = uid; exception when undefined_table then null; end;
  begin delete from public.song_texts where user_id = uid; exception when undefined_table then null; end;
  begin delete from public.ableton_exports where user_id = uid; exception when undefined_table then null; end;

  -- The account itself. Cascades to everything that references auth.users on delete cascade.
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
