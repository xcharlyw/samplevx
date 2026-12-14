# SampleVX MCP connector (v1, private)

One remote MCP server (Streamable HTTP, stateless, protocol `2025-03-26` and `2025-06-18`) for Claude, Grok and Meta/Muse.
Phase 1 is private: one bearer token, one account (the owner's). Issue #189. Per-user OAuth: see below (issue #195).

## Hosting choice

A Supabase Edge Function `mcp` (`supabase/functions/mcp`), like SoulVX. Reason: `api/` already holds 12 Vercel Functions (the Hobby limit), so a
13th route would break deployment. The code is plain TypeScript in `handler.ts` (tested by `tests/mcp.test.ts`); `index.ts` is only the Deno entry.

## Endpoint

`https://<supabase-project-ref>.supabase.co/functions/v1/mcp` (POST only, public HTTPS). A cleaner `mcp.<domain>/mcp` URL needs a
SampleVX domain: **open question for Charly** (OAuth uses `https://loopvx-native.vercel.app/mcp` meanwhile). The web app stays on `loopvx-native.vercel.app`.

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

## Per-user OAuth 2.1 (issue #195)

For the Claude / ChatGPT connector. The static bearer token above stays as the owner's fallback (both scopes, `SAMPLEVX_MCP_USER_ID`). Same design as SoulVX.

- **Edge Function `mcp-oauth`** (`supabase/functions/mcp-oauth`, no imports but Web Crypto: fast cold 401 and discovery). Endpoints on the issuer
  `https://loopvx-native.vercel.app` (Vercel rewrites in `vercel.json` to `https://<ref>.supabase.co/functions/v1/...`):
  `/.well-known/oauth-protected-resource` (+ `/mcp`), `/.well-known/oauth-authorization-server`, `POST /oauth/register` (DCR, public clients),
  `POST /oauth/token`, `POST /oauth/revoke`, `POST /oauth/consent` (JSON API of the consent page), and `/mcp` → the `mcp` function.
- **Consent page** `/mcp-connect` = static `public/mcp-connect.html|js|css` (Supabase's gateway turns HTML from a function into text/plain, so the page lives on Vercel).
  The user signs in with the **SampleVX e-mail + password** (+ TOTP code when the account has one). **No Google sign-in.** The function verifies the login with
  Supabase Auth itself and takes `sub` from there, never from the browser. It only accepts the call with the `Origin` of the consent page; CSP + `frame-ancestors 'none'` on the page.
  A "Schreiben erlauben" tick (default on, only shown when the client asks for write) decides whether `samplevx:write` is granted.
- **Rules**: PKCE **S256 only**, exact redirect URI match (https, or http on localhost/127.0.0.1/[::1]; unknown client or redirect never redirects), `resource` must be
  `https://loopvx-native.vercel.app/mcp`. Codes: single use, 2 min, hashed; reuse revokes the grant. Access token: HS256 JWT, 15 min, `iss`, `aud` = resource, `sub` = user,
  `scope` `samplevx:read` / `samplevx:write`. Refresh token: 256-bit random, only the SHA-256 is stored, rotates on every use (30 days), **reuse of a spent token revokes the grant**.
  `/oauth/revoke` takes a refresh or access token and revokes the whole grant; a revoked grant also stops access tokens still valid (one lookup per tool call).
  Open registration is capped at 10 000 clients.
- **Scopes**: without `samplevx:write` the write tool is not in `tools/list` and a call answers HTTP 403 `insufficient_scope`. The `confirm: true` gate stays on top.
- **Per user**: tools query with the token's `sub` (`user_id=eq.<sub>`); still the service role inside, so only that code protects the data (RLS does not).
- **Google**: untouched. No Google OAuth, scope, token, Drive data or tool.
- **Tables** (`supabase/mcp-oauth.sql` = `supabase/migrations/20261214000000_mcp_oauth.sql`, idempotent): `mcp_oauth_clients|grants|codes|refresh_tokens`, RLS on, no policy, rights revoked from anon/authenticated.
- **Secrets**: `MCP_OAUTH_SECRET` (new, >= 32 random chars; changing it logs every client out). Optional `MCP_OAUTH_ISSUER`, `MCP_RESOURCE_URL`, `MCP_CONSENT_URL`.
- **Own domain later** (`mcp.samplevx.app`): alias it to the same Vercel project, set `MCP_OAUTH_ISSUER=https://mcp.samplevx.app` (resource and consent URL follow), re-add the connector. No code change.

Deploy order: see the PR description. Both functions: `supabase functions deploy mcp-oauth --no-verify-jwt` and `supabase functions deploy mcp --no-verify-jwt`.

## Later

Directory listing material, AI generation tools only with cost limits, a user-scoped client + RLS instead of the service role.
