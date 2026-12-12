# SampleVX MCP connector (v1, private)

One remote MCP server (Streamable HTTP, stateless, protocol `2025-03-26` and `2025-06-18`) for Claude, Grok and Meta/Muse.
Phase 1 is private: one bearer token, one account (the owner's). Issue #189.

## Hosting choice

A Supabase Edge Function `mcp` (`supabase/functions/mcp`), like SoulVX. Reason: `api/` already holds 12 Vercel Functions (the Hobby limit), so a
13th route would break deployment. The code is plain TypeScript in `handler.ts` (tested by `tests/mcp.test.ts`); `index.ts` is only the Deno entry.

## Endpoint

`https://<supabase-project-ref>.supabase.co/functions/v1/mcp` (POST only, public HTTPS). A cleaner `mcp.<domain>/mcp` URL needs a
SampleVX domain: **open question for Charly**. The web app stays on `loopvx-native.vercel.app`.

## Setup (once, by the owner)

1. Run `supabase/mcp.sql` in the Supabase SQL editor (table `mcp_project_drafts`).
2. Make a long random token (e.g. `openssl rand -hex 32`; at least 32 characters) and the owner's Supabase user id (Auth → Users).
3. `supabase secrets set SAMPLEVX_MCP_TOKEN=<token> SAMPLEVX_MCP_USER_ID=<user uuid>`
4. `supabase functions deploy mcp --no-verify-jwt`

Wrong or missing token = 401. Missing config = 503, nothing is read. The token is never in the repo, logs or answers; it is not the Supabase
anon or service key and not a SoulVX token.

## Tools

| Tool | Kind | What |
| --- | --- | --- |
| `samplevx_list_projects` | read | project **drafts** made through this connector |
| `samplevx_get_project` | read | one draft by id |
| `samplevx_list_packs` | read | published packs (title, artist, genre, BPM, key); no price, buy or unlock state |
| `samplevx_community_profile` | read | own handle, display name, genre, bio |
| `samplevx_create_project` | write | a draft (name + BPM); **writes only with `confirm: true`**, same name twice = no duplicate |

Not possible with current data, said openly: the app's real projects live in the user's Google Drive (and on the device), not in the database. Reading
them would need Google tokens, which this connector must not use. So "projects" here are drafts only; the app does not show them yet.
No delete, payment, ElevenLabs or Gemini tools.

## Data access and its limit

Phase 1 uses the **service role** inside the function (like SoulVX today): every query names its columns (never `select=*`) and filters
by `user_id` = `SAMPLEVX_MCP_USER_ID` (packs: `status = published`). RLS does not protect these calls, only that code does. Phase 2 replaces this with per-user OAuth.

## Add it to a client

- **Claude**: Customize → Connectors → Add custom connector, URL above, header `Authorization: Bearer <token>`.
- **Grok**: grok.com/connectors → Custom (or Grok Bot → Connect apps) → Remote HTTPS, same URL and header.
- **Meta / Muse**: ask Mate; the token is entered through the secure entry, never in chat.
- **ChatGPT**: cannot send a typed key; needs OAuth (phase 2).

## Google

This connector does not touch Google: no scope, consent screen, redirect URI, Drive/Gmail/Calendar tool, or Google token; no Google data goes to a client.

## Phase 2 (not built)

OAuth 2.0 per user (Supabase Auth as authorization server, dynamic client registration, PKCE, user-scoped client + RLS, no service role), directory
listing material, AI generation tools only with cost limits.
