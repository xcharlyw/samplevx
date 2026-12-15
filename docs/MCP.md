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

1. **Manual SQL step:** run `supabase/mcp.sql` in the Supabase SQL editor (table `mcp_project_drafts`, the `data` / `updated_at` columns and the functions `mcp_drafts_list` / `mcp_draft_remove` the app uses to import). Idempotent; the same SQL is in `supabase/migrations/20261214120000_mcp_project_data.sql`.
2. Make a long random token (e.g. `openssl rand -hex 32`; at least 32 characters) and the owner's Supabase user id (Auth → Users).
3. `supabase secrets set SAMPLEVX_MCP_TOKEN=<token> SAMPLEVX_MCP_USER_ID=<user uuid>`
4. `supabase functions deploy mcp --no-verify-jwt`

Wrong or missing token = 401. Missing config = 503, nothing is read. The token is never in the repo, logs or answers; it is not the Supabase
anon or service key and not a SoulVX token.

## Full songs: sections, variants, arrangement (issue #197, part B)

`build_project` takes `sections` (`[{"name":"Intro","bars":16},{"name":"Drop","bars":32}]`; up to 32 sections, 128 bars each, 256 bars in all). A track's `pattern` / `notes` is its
loop (`bars` long); it repeats over every section the track plays in (`plays_in`: section names, default all) and is cut at the section end. `variants` gives one section its own
`pattern` / `notes` (a fill, a different drop; `bars` default = the whole section). Each section becomes one clip per track and one marker (`Project.markers`), so the app shows them as sections.
Max 20000 notes per project. Without `sections` nothing changes (one clip from bar 1).
`write_midi` with `start_bar` (1 = song start) edits the clip that starts there, or adds one if the bars are free (an overlap is refused); a track with several clips needs `start_bar`.
`samplevx_arrange` ops: `copy` (clip at `from_bar` to `to_bar`, `times` times back to back), `section`, `remove_section`. Not tested live yet (jest only: `tests/mcpSong.test.ts`).

## Tools

| Tool | Kind | What |
| --- | --- | --- |
| `samplevx_list_projects` | read | project drafts: name, BPM, key, genre, track count, created/updated |
| `samplevx_get_project` | read | one project in detail: tracks (id, role, instrument/sample, volume, pan, clips, note range, drum step pattern), arrangement bars + sections |
| `samplevx_list_packs` | read | published packs (title, artist, genre, BPM, key); no price, buy or unlock state |
| `samplevx_community_profile` | read | own handle, display name, genre, bio |
| `samplevx_create_project` | write | a draft (name + BPM); **writes only with `confirm: true`**, same name twice = no duplicate |
| `samplevx_build_project` | write | a whole starter project from structured parameters (issue #197, below); **`confirm: true`**, same title only replaced with `replace: true` + confirm |
| `samplevx_write_midi` | write | notes into a MIDI track (bassline / lead / chords), `append` or `replace` (replace needs `confirm: true`); `start_bar` picks or adds the clip at that bar |
| `samplevx_arrange` | write | arrange a draft without touching notes: copy a clip to other bars, set or remove section markers; all ops checked first, all or nothing |
| `samplevx_set_lyrics` | write | lyrics (title + sections verse / chorus / drop …) on a project; replacing needs `confirm: true`; `generate: true` + `confirm: true` queues the AI vocal (issue #198, below) |
| `samplevx_release_check` | read | release checklist (pass / warn / missing) from stored data, with next steps (issue #198, below) |

Tool counts: read tools 5 (`list_projects`, `get_project`, `list_packs`, `community_profile`, `release_check`), write tools 5 (`create_project`, `build_project`, `write_midi`, `arrange`, `set_lyrics`).
Not possible with current data, said openly: the app's real projects live in the user's Google Drive (and on the device), not in the database. Reading
them would need Google tokens, which this connector must not use. So "projects" here are drafts only. **App import (issue #197):** Projekte → section „Aus Claude (MCP)“ lists the signed-in user's drafts that hold a whole project; „Öffnen" saves it as a normal project (same id, so opening again after Claude changed it updates the same project; the app asks first when the local copy is newer), installs the Starter-Kit sounds it plays and opens it. Tracks, sampler sounds, drum patterns and MIDI notes arrive as built (the draft *is* the app's Project JSON). The app reads through two security-definer functions on `auth.uid()`; the table itself stays closed to the app's keys. Code: `src/lib/mcpDrafts.ts` (+ pure `mcpDraftShape.ts`, tested in `src/lib/mcpShape.test.ts`).

**Cold start:** `initialize`, `ping` and `tools/list` touch no database. Read tools now run in parallel with the OAuth grant check (one round trip less); their answer is dropped when the grant is revoked. Write tools still check the grant first. The remaining first-call delay is the Edge Function's own cold start, which code cannot remove; if Muse still times out, check the function's region and keep-warm pings (not measured here).
No delete, payment, ElevenLabs or Gemini tools (the lyrics tool only *queues* a vocal request, below).

## Data access and its limit

Phase 1 uses the **service role** inside the function (like SoulVX today): every query names its columns (never `select=*`) and filters
by `user_id` = `SAMPLEVX_MCP_USER_ID` (packs: `status = published`). RLS does not protect these calls, only that code does. Phase 2 replaces this with per-user OAuth.

## Add it to a client

- **Claude**: Customize → Connectors → Add custom connector, URL above, header `Authorization: Bearer <token>`.
- **Grok**: grok.com/connectors → Custom (or Grok Bot → Connect apps) → Remote HTTPS, same URL and header.
- **Meta / Muse**: ask Mate; the token is entered through the secure entry, never in chat.
- **ChatGPT**: cannot send a typed key; needs OAuth (phase 2).

## Make music: build a project, write MIDI (issue #197)

Needs `supabase/mcp.sql` run again (or `supabase/migrations/20261214120000_mcp_project_data.sql`): adds `data jsonb` and `updated_at` to `mcp_project_drafts`.

**Where the data lives**: the app's real projects are in Google Drive and this connector must not touch Google. So the tools keep a project in the draft row as JSON in the
**app's own `Project` shape** (`src/types.ts`: tracks, MIDI clips, notes in bars, `synth` sampler settings; `src/lib/mcpShape.test.ts` checks it against `createProject` / `createTrack` /
`SAMPLER_PRESET`). The Edge Function cannot import app code, so the pure logic is `supabase/functions/_shared/music.ts` (no imports). **The app does not show these projects yet**
(there is no import from drafts into the app); that is the next step. Everything else works through Claude.

- **Per user**: every query filters `user_id` = the token's `sub` (service role inside, so only that code protects the data). No Google tool, scope or token.
- **Scopes**: `build_project` and `write_midi` are hidden from `tools/list` without `samplevx:write`; a call answers HTTP 403 `insufficient_scope`. Read tools need only `samplevx:read`.
- **Confirm gates**: `build_project` without `confirm: true` writes nothing and answers the plan to show the user; an existing title is never touched without `replace: true` **and** `confirm`.
  `write_midi` `append` writes at once (it only adds), `replace` needs `confirm: true`. Both write tools are marked `destructiveHint: true` because they can overwrite.
  A write is refused when the project changed since it was read (`updated_at` guard).
- **Notes**: `pitch` = MIDI number 0-127 or a name (`F1`, `A#2`, `Bb1`; **C3 = 60**, like Ableton and the app). Give `start_beat` or `start_step` and `length_beats` or `length_steps` (4 beats = 1 bar, 4 steps = 1 beat),
  `velocity` 0..1 (or 1..127). Starts are counted from the clip start. Checked: pitch range, start >= 0, the note ends inside the clip, length >= a 64th, no two notes of the same pitch overlapping (also against
  notes already in the clip on append); different pitches may overlap (chords). Max 2000 notes per call, clips up to 64 bars. All problems are listed together and nothing is written.
  The answer: note count, pitch range (names + numbers), bars, whether it is polyphonic.
- **Tracks**: a role (`kick`, `bass`, `lead`, `chords`, `hats`, `clap`, `fx`, `vocal`) makes a MIDI track (vocal = empty audio track). A role finds its track in `write_midi` when exactly one track has it, else use `track_id`.
  Drum roles take `pattern`: 16 steps per bar as a string (`x` hit, `X` accent, `-` rest; 32 steps = 2-bar pattern, repeated over the clip) or a list of step numbers. Tracks take `volume` (0..1.5) and `pan` (-1..1).
- **Sounds**: the 25 Starter-Kit sounds (`public/starter/manifest.json`, ids `starter:<file>`) play on a sampler. `sound` may be the name ("Kick 01 Hard") or the id. Not found = the closest Starter sound
  (matching words, else the role's default, bass/synth in the project key first) and the substitution is listed in the result. `bass` / `lead` / `chords` with notes and no `sound` use the app's built-in synth. The Library (user samples) is **not** searched:
  it lives in the user's Drive. The Starter sounds are still placeholders (`docs/STARTER-KIT.md`).

### Example prompts for Claude

Hard techno 155 BPM starter:

> Build me a hard techno starter in SampleVX: "Hard Techno 155", 155 BPM, F minor, 8 bars. Kick on every beat (Kick 01 Hard), offbeat open hat (Hat 03 Open), clap on 2 and 4,
> a rolling 16th bass on F1 with accents, and an empty vocal track. Show me the plan first, then create it when I say yes.

Claude calls `samplevx_build_project` (first without `confirm`, then with it). The kick pattern is `"x---x---x---x---"`, the open hat `"--x---x---x---x-"`, the clap `"----x-------x---"`;
the bass is `notes` of `F1` at every `start_step` 0..15, `length_steps: 1`, `velocity` 1 on the beat steps.

Melodic lead over a hard kick:

> Open my project "Hard Techno 155" (list projects, then get it). Write a melodic lead on the lead track in F minor: a 4-bar phrase, 8th notes, around C4 to G4, ending on F4. Use append.
> Then add chords on the same track: F minor, Db major, Ab major, Eb major, one chord per bar, as 3-note chords.

Claude calls `samplevx_get_project` for the ids, then `samplevx_write_midi` with `role: "lead"` (or the `track_id`), `notes` like `{ "pitch": "C4", "start_beat": 0, "length_beats": 0.5, "velocity": 0.9 }`.
For chords three notes share the same `start_beat`. A second phrase over the first needs `mode: "replace"` and your yes (`confirm: true`).

Change something:

> Replace the lead with a simpler two-note riff.

Claude asks (the tool answers with the question), you agree, it calls `samplevx_write_midi` with `mode: "replace"`, `confirm: true`.

### Not tested live

Only tested with mocks (jest fake database, `tests/mcpMusic.test.ts`): never run against the real Supabase, never deployed, never called from Claude / ChatGPT. The SQL columns are untried on the real database.
Not done: the app importing these projects, deleting a project through MCP, reading projects from Drive, library (non-Starter) sounds, audio. The Starter-Kit sounds are placeholders; nothing was heard.

## Lyrics, AI vocal request and release check (issue #198)

**`samplevx_set_lyrics`** (scope `samplevx:write`): `project_id`, optional `title`, `sections` = `[{ type: intro|verse|chorus|drop|bridge|outro, text }]` (one line per row), optional `generate`, `confirm`.
- Limits mirror the app's vocal request (`api/vocals.ts`, checked by a test): 2500 characters in total (`MAX_SPEAK_CHARS`), 200 per line, 16 sections. All problems are listed and nothing is written.
- First lyrics are saved at once. **Existing lyrics are replaced only with `confirm: true`**; without it the answer is the question for the user.
- `generate: true` needs `confirm: true` too, otherwise nothing is queued and the answer is the question (with line / character count and a note that credits are used). It stores a **queued vocal request**
  (`status: 'queued'`, `mode: 'speech'`, chars, lines) next to the lyrics; the sections go to the AI Vocals composition plan verbatim (blank line = new section, as in `buildPlan`).
- **This connector never calls ElevenLabs and spends nothing.** The vocal is generated in the app with the user's own ElevenLabs credits. The app does not track credits, so only the character count is reported (about one credit per character, unverified).
  **A cloned voice speaks (text-to-speech), it does not sing**; the tool description says so.
- Answer: the lyrics as saved (`text`), size, `replaced`, and the vocal status (`queued` / `none`). Lyrics and the request live in the draft's JSON (`lyrics`, `vocalRequest`); the app's import ignores both fields.
- Not done: the app does not yet read `vocalRequest` and start the generation (a later step), and it does not yet show the lyrics. Until then the status stays `queued` in stored data.

**`samplevx_release_check`** (scope `samplevx:read`, read-only): one project, from stored data only. Items: length (bars, minutes; warn under 64 bars), BPM, key, track count, kick / bass / lead present, empty tracks (an empty vocal track is fine),
MIDI notes, lyrics, AI vocal request, title (warn for a default name), cover (always `missing`: drafts store none), export formats (the app's WAV / stems / Ableton / `.loopvx`, not run here). Each item is `pass`, `warn` or `missing`;
`next_steps` names the tool that fixes it (`samplevx_write_midi`, `samplevx_build_project` with `replace` + `confirm`, `samplevx_set_lyrics`) or says it needs the app. **No audio analysis**: loudness, mix and sound are not judged (the answer says so).

Example prompt: "Check if 'Hard Techno 155' is ready to release and fix what you can" → `samplevx_list_projects`, `samplevx_release_check`, then `samplevx_write_midi` for an empty lead. Lyrics: "Write 8 lines of hard techno lyrics in German for the drop and save them on the project; don't generate the vocal yet" → `samplevx_set_lyrics` without `generate`.

Tests: `tests/mcpMusic.test.ts` (lyrics validation and limits, confirm gates, no ElevenLabs request, per-user filter, scope hiding / 403, checklist logic). **Not tested live**: mocks only, never deployed or called from Claude; the queued request is not picked up by the app yet.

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

### Not tested live (app import)

The two SQL functions were never run on the real Supabase; the import was only unit-tested (`projectFromDraft`) and type-checked, not clicked through in a browser or on an iPhone; the cold-start change is not timed; Starter-Kit sounds are still placeholders and nothing was heard.
