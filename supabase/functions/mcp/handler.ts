// SampleVX MCP server v1. Streamable HTTP, stateless, JSON answers only. Two ways in: a per-user OAuth access token
// (issue #195, issued by the Edge Function `mcp-oauth`, scope samplevx:read / samplevx:write) and the owner's static bearer token (fallback).
// Plain TypeScript with no Deno or Node imports, so jest (tests/mcp.test.ts) and the Edge Function (index.ts) run the same code.
// Env: SAMPLEVX_MCP_TOKEN + SAMPLEVX_MCP_USER_ID (static owner fallback), MCP_OAUTH_SECRET (+ optional issuer/resource) for OAuth,
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Tokens are never logged or answered. No Google API, token or scope is used here.
// @ts-ignore Deno needs the .ts extension, tsc does not allow it
import { hasWrite, parseScope, resourceMetadataUrl, same, SCOPE_READ, SCOPE_WRITE, UUID, verifyAccessToken, type OAuthConfig } from '../_shared/oauth.ts';

// @ts-ignore Deno needs the .ts extension, tsc does not allow it
import { buildProject, convertNotes, lyricStats, lyricsText, noteSummary, releaseCheck, ROLES, summarizeProject, validateLyrics, LYRIC_TYPES, MAX_BARS, MAX_LYRIC_CHARS, MAX_LYRIC_LINE, MAX_NOTES, MAX_SECTIONS, MAX_SECTION_BARS, MAX_SONG_BARS, arrangeProject, type ArrangeOp, type Lyrics, type Note, type Project, type Role, type VocalRequest } from '../_shared/music.ts';

export type McpEnv = { token?: string; userId?: string; supabaseUrl?: string; serviceKey?: string; oauth?: OAuthConfig | null };
type Fetch = typeof fetch;

const PROTOCOLS = ['2025-06-18', '2025-03-26'];
const SERVER = { name: 'samplevx', title: 'SampleVX', version: '1.0.0' };

type Json = Record<string, unknown>;
type Tool = { name: string; title: string; description: string; inputSchema: Json; annotations: Json };

const NO_ARGS = { type: 'object', properties: {}, additionalProperties: false };
const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const NOTES_SCHEMA = {
  type: 'array',
  maxItems: MAX_NOTES,
  description: 'Notes from the clip start. Give start_beat OR start_step and length_beats OR length_steps (4 beats = 1 bar, 4 steps = 1 beat).',
  items: {
    type: 'object',
    properties: {
      pitch: { description: 'MIDI number 0-127 or a name like "F2", "A#3", "Bb1" (C3 = 60)' },
      start_beat: { type: 'number', minimum: 0 },
      start_step: { type: 'number', minimum: 0 },
      length_beats: { type: 'number', exclusiveMinimum: 0 },
      length_steps: { type: 'number', exclusiveMinimum: 0 },
      velocity: { type: 'number', description: '0..1 (default 0.8) or 1..127' },
    },
    required: ['pitch'],
    additionalProperties: false,
  },
};

export const TOOLS: Tool[] = [
  {
    name: 'samplevx_list_projects',
    title: 'List SampleVX project drafts',
    description:
      'Lists the user\'s project drafts made through this connector: name, BPM, key, genre, track count, created/updated. The full projects of the app live in the user\'s Google Drive and are NOT read by this connector.',
    inputSchema: NO_ARGS,
    annotations: ro,
  },
  {
    name: 'samplevx_get_project',
    title: 'Get one SampleVX project draft in detail',
    description:
      'One project draft by id as compact JSON: name, BPM, key, genre, tracks (id, role, instrument/sample, volume, pan, clips, note ranges, drum step pattern), arrangement length and sections. No audio. Use the track ids with samplevx_write_midi.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Draft id from samplevx_list_projects' } }, required: ['id'], additionalProperties: false },
    annotations: ro,
  },
  {
    name: 'samplevx_list_packs',
    title: 'List published sample packs',
    description: 'The published sample packs in the SampleVX catalogue: title, artist, genre, BPM range and key. No purchase or unlock state.',
    inputSchema: NO_ARGS,
    annotations: ro,
  },
  {
    name: 'samplevx_community_profile',
    title: 'Get own community profile',
    description: 'The owner\'s SampleVX community profile: handle, display name, genre and bio.',
    inputSchema: NO_ARGS,
    annotations: ro,
  },
  {
    name: 'samplevx_create_project',
    title: 'Create a SampleVX project draft',
    description:
      'Creates a project draft (name + BPM). Writes nothing unless confirm is true: without it the answer is the question to ask the user. The same name twice creates no duplicate.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 80 },
        bpm: { type: 'integer', minimum: 40, maximum: 250, description: 'Default 150' },
        confirm: { type: 'boolean', description: 'Must be true, after the user agreed, to write.' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'samplevx_build_project',
    title: 'Build a starter project from structured parameters',
    description:
      'Builds a whole starter project draft: title, genre, BPM, key and tracks. Each track has a role (kick, bass, lead, chords, hats, clap, fx, vocal), an optional sound (a Starter-Kit sound; if it does not exist the closest one is used and the substitution is reported), a drum pattern (16 steps per bar, "x---x---x---x---", X = accent) or notes, volume and pan. For a whole song give sections (intro, build, drop, break, outro ... with bars): the pattern or notes of a track (its loop of `bars` bars) repeat over each section it plays in; plays_in picks the sections, variants gives one section its own pattern or notes (a fill, a different drop). Sections become markers and one clip per section. Writes nothing unless confirm is true. A project with the same name is only replaced with replace: true (and confirm).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 80 },
        genre: { type: 'string', maxLength: 40 },
        bpm: { type: 'integer', minimum: 40, maximum: 250, description: 'Default 155' },
        key: { type: 'string', description: 'e.g. "F minor", "Am", "C major". Default E minor' },
        bars: { type: 'integer', minimum: 1, maximum: MAX_BARS, description: 'Default clip length in bars (default 8)' },
        sections: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_SECTIONS,
          description: `The song in order, e.g. [{"name":"Intro","bars":16},{"name":"Drop","bars":32}]. Up to ${MAX_SONG_BARS} bars in all.`,
          items: {
            type: 'object',
            properties: { name: { type: 'string', maxLength: 40 }, bars: { type: 'integer', minimum: 1, maximum: MAX_SECTION_BARS } },
            required: ['name', 'bars'],
            additionalProperties: false,
          },
        },
        tracks: {
          type: 'array',
          minItems: 1,
          maxItems: 16,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', maxLength: 40 },
              role: { type: 'string', enum: ROLES },
              sound: { type: 'string', description: 'Starter-Kit sound, e.g. "Kick 01 Hard" or "starter:Kick_01_Hard"' },
              pattern: { description: 'Drum steps: string of 16 steps per bar (x hit, X accent, - rest) or a list of step numbers' },
              notes: NOTES_SCHEMA,
              bars: { type: 'integer', minimum: 1, maximum: MAX_BARS, description: 'Length of the pattern / notes loop in bars. With sections it repeats over each section.' },
              plays_in: { type: 'array', items: { type: 'string' }, description: 'Section names this track plays in (default: all). Needs sections.' },
              variants: {
                type: 'object',
                description: 'Needs sections. Section name -> its own { pattern | notes, bars? } instead of the track loop (bars default: the whole section).',
                additionalProperties: { type: 'object', properties: { pattern: {}, notes: NOTES_SCHEMA, bars: { type: 'integer', minimum: 1, maximum: MAX_SECTION_BARS } }, additionalProperties: false },
              },
              volume: { type: 'number', minimum: 0, maximum: 1.5, description: '1 = 0 dB, default 0.8' },
              pan: { type: 'number', minimum: -1, maximum: 1 },
            },
            required: ['role'],
            additionalProperties: false,
          },
        },
        replace: { type: 'boolean', description: 'Replace an existing project with the same title.' },
        confirm: { type: 'boolean', description: 'Must be true, after the user agreed, to write.' },
      },
      required: ['title', 'tracks'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'samplevx_write_midi',
    title: 'Write MIDI notes into a track',
    description:
      'Writes notes into a MIDI track of a project draft (bassline, lead, chords). Pitch = MIDI number or note name (C3 = 60). Position and length in beats (4 per bar) or 16th steps. mode "append" adds to the clip (rejects overlaps of the same pitch); mode "replace" overwrites the clip\'s notes and writes nothing unless confirm is true. With start_bar it edits (or adds) the clip that starts at that bar, so one track can hold different material per section. Returns note count, pitch range and bars.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        track_id: { type: 'string', description: 'From samplevx_get_project' },
        role: { type: 'string', enum: ROLES, description: 'Alternative to track_id when exactly one track has this role' },
        notes: NOTES_SCHEMA,
        bars: { type: 'integer', minimum: 1, maximum: MAX_BARS, description: 'Clip length in bars (default: the existing clip, else 4)' },
        start_bar: { type: 'integer', minimum: 1, maximum: MAX_SONG_BARS, description: 'Bar (1 = song start) where the clip starts. Needed when the track has several clips; a new clip is made if none starts there.' },
        mode: { type: 'string', enum: ['append', 'replace'], description: 'Default append' },
        confirm: { type: 'boolean', description: 'Required for replace.' },
      },
      required: ['project_id', 'notes'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'samplevx_set_lyrics',
    title: 'Save lyrics on a project and optionally queue the AI vocal',
    description:
      `Saves lyrics on a project draft: a title and sections (${LYRIC_TYPES.join(', ')}) with text, one line per row. Limits: ${MAX_LYRIC_CHARS} characters in total, ${MAX_LYRIC_LINE} per line, 16 sections. Existing lyrics are only replaced with confirm: true. With generate: true (and confirm: true) the AI vocal is QUEUED with exactly these lyrics (verbatim, sections as blocks); this connector never calls ElevenLabs itself: the vocal is generated in the app with the user's own credits, and nothing is spent here. The voice SPEAKS the text (text-to-speech); a cloned voice does not sing. Returns the lyrics, their size and the vocal status.`,
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        title: { type: 'string', maxLength: 80, description: 'Song / lyrics title' },
        sections: {
          type: 'array',
          minItems: 1,
          maxItems: 16,
          items: { type: 'object', properties: { type: { type: 'string', enum: [...LYRIC_TYPES] }, text: { type: 'string', description: 'One line per row' } }, required: ['type', 'text'], additionalProperties: false },
        },
        generate: { type: 'boolean', description: 'Queue the AI vocal with these lyrics. Needs confirm: true.' },
        confirm: { type: 'boolean', description: 'Must be true, after the user agreed, to replace lyrics or to queue the vocal.' },
      },
      required: ['project_id', 'sections'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'samplevx_release_check',
    title: 'Check a project for release readiness',
    description:
      'Read-only checklist (pass / warn / missing) for one project draft from stored data: length in bars and minutes, BPM, key, track count, kick / bass / lead present, empty tracks, MIDI notes, lyrics and vocal request, title, cover, export formats. Returns concrete next steps naming the tools to use. No audio is analysed: it says nothing about loudness or sound.',
    inputSchema: { type: 'object', properties: { project_id: { type: 'string' } }, required: ['project_id'], additionalProperties: false },
    annotations: ro,
  },
  {
    name: 'samplevx_arrange',
    title: 'Arrange a project draft: copy clips, set sections',
    description:
      'Arranges a project draft without touching its notes. ops: {"op":"copy","track_id"|"role","from_bar":1,"to_bar":33,"times":1} copies the clip that starts at from_bar to to_bar (repeated back to back `times` times; rejects overlaps); {"op":"section","name":"Drop","bar":33} sets a section marker (the same name moves it); {"op":"remove_section","name":"Drop"}. Bars count from 1. All ops are checked first; nothing is written if one fails.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        ops: {
          type: 'array',
          minItems: 1,
          maxItems: 64,
          items: {
            type: 'object',
            properties: {
              op: { type: 'string', enum: ['copy', 'section', 'remove_section'] },
              track_id: { type: 'string' },
              role: { type: 'string', enum: ROLES },
              from_bar: { type: 'integer', minimum: 1, maximum: MAX_SONG_BARS },
              to_bar: { type: 'integer', minimum: 1, maximum: MAX_SONG_BARS },
              times: { type: 'integer', minimum: 1, maximum: 64 },
              name: { type: 'string', maxLength: 40 },
              bar: { type: 'integer', minimum: 1, maximum: MAX_SONG_BARS },
            },
            required: ['op'],
            additionalProperties: false,
          },
        },
      },
      required: ['project_id', 'ops'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
];

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
const rpcError = (id: unknown, code: number, message: string) => reply({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const toolText = (text: string, isError = false) => ({ content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) });
const toolJson = (data: unknown) => toolText(JSON.stringify(data, null, 2));

const DB_TIMEOUT_MS = 8000; // one database call
const TOOL_TIMEOUT_MS = 15000; // a whole tool call: a structured error instead of a hang

class Db {
  constructor(private env: McpEnv, private f: Fetch) {}
  async rest(path: string, init: RequestInit = {}): Promise<unknown[] | null> {
    // Every database call has its own deadline: a stalled connection used to hang the whole tool call until the client gave up.
    const started = Date.now();
    try {
      const res = await this.f(`${this.env.supabaseUrl!.replace(/\/$/, '')}/rest/v1/${path}`, {
        ...init,
        signal: AbortSignal.timeout(DB_TIMEOUT_MS),
        headers: { apikey: this.env.serviceKey!, Authorization: `Bearer ${this.env.serviceKey!}`, 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) },
      });
      const ms = Date.now() - started;
      if (ms > 2000) console.warn(`mcp: slow database call (${ms} ms, ${path.split('?')[0]}, status ${res.status})`);
      if (!res.ok) console.error(`mcp: database answered ${res.status} for ${path.split('?')[0]}`);
      return res.ok ? ((await res.json().catch(() => [])) as unknown[]) : null;
    } catch (e) {
      console.error(`mcp: database call failed after ${Date.now() - started} ms (${path.split('?')[0]}): ${(e as Error)?.name ?? 'error'}`);
      return null;
    }
  }
}

const DRAFT_COLS = 'id,name,bpm,created_at,updated_at,data';
const PACK_COLS = 'id,title,artist,label,genre,bpm_min,bpm_max,key,description';
const PROFILE_COLS = 'handle,display_name,genre,bio';

type Row = { id: string; name: string; bpm: number; created_at?: string; updated_at?: string; data?: Project | null };
const newClipId = () => (globalThis as { crypto?: { randomUUID(): string } }).crypto?.randomUUID() ?? String(Math.random());
const listItem = (r: Row) => ({ id: r.id, name: r.name, bpm: r.bpm, key: r.data?.key ?? null, genre: r.data?.genre ?? null, track_count: r.data?.tracks.length ?? 0, created_at: r.created_at, updated_at: r.updated_at });

function withDeadline(p: Promise<unknown>, ms: number, name: string): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<unknown>((resolve) => {
    timer = setTimeout(() => {
      console.error(`mcp: tool ${name} exceeded ${ms} ms`);
      resolve(toolText('Die Abfrage hat zu lange gedauert (timeout). Bitte gleich nochmal versuchen.', true));
    }, ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

async function callTool(name: string, args: Json, userId: string, env: McpEnv, f: Fetch) {
  const db = new Db(env, f);
  const uid = encodeURIComponent(userId);
  const failed = toolText('Die Daten konnten gerade nicht gelesen werden (server error).', true);
  switch (name) {
    case 'samplevx_list_projects': {
      const rows = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&select=${DRAFT_COLS}&order=created_at.desc&limit=50`)) as Row[] | null;
      return rows
        ? toolJson({ projects: rows.map(listItem), note: 'Only drafts made through this connector. The projects of the app are in Google Drive and are not read here.' })
        : failed;
    }
    case 'samplevx_get_project': {
      if (typeof args.id !== 'string' || !UUID.test(args.id)) return toolText('id must be a draft id from samplevx_list_projects.', true);
      const rows = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&id=eq.${args.id}&select=${DRAFT_COLS}&limit=1`)) as Row[] | null;
      if (!rows) return failed;
      if (!rows[0]) return toolText('No draft with this id.', true);
      const r = rows[0];
      return toolJson(r.data ? { ...summarizeProject(r.data, r), id: r.id } : { id: r.id, name: r.name, bpm: r.bpm, created_at: r.created_at, track_count: 0, tracks: [], note: 'A plain draft (name + BPM) without tracks.' });
    }
    case 'samplevx_list_packs': {
      const rows = await db.rest(`packs?status=eq.published&select=${PACK_COLS}&order=created_at.desc&limit=50`);
      return rows ? toolJson({ packs: rows }) : failed;
    }
    case 'samplevx_community_profile': {
      const rows = await db.rest(`profiles?user_id=eq.${uid}&select=${PROFILE_COLS}&limit=1`);
      if (!rows) return failed;
      return rows[0] ? toolJson(rows[0]) : toolText('No community profile yet (it is made on the first visit of the Community tab).', true);
    }
    case 'samplevx_create_project': {
      const pname = typeof args.name === 'string' ? args.name.trim() : '';
      const bpm = args.bpm === undefined ? 150 : args.bpm;
      if (!pname || pname.length > 80) return toolText('name must be 1 to 80 characters.', true);
      if (typeof bpm !== 'number' || !Number.isInteger(bpm) || bpm < 40 || bpm > 250) return toolText('bpm must be a whole number from 40 to 250.', true);
      if (args.confirm !== true) {
        return toolText(`Not created yet. Ask the user: create the project draft "${pname}" at ${bpm} BPM? If yes, call this tool again with confirm: true.`);
      }
      // A unique index on (user_id, lower(name)) plus ignore-duplicates: a retry returns no row and creates nothing.
      const rows = await db.rest('mcp_project_drafts?on_conflict=user_id,name_key', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
        body: JSON.stringify({ user_id: userId, name: pname, name_key: pname.toLowerCase(), bpm }),
      });
      if (!rows) return toolText('The draft could not be saved (server error).', true);
      if (!rows[0]) return toolText(`A draft named "${pname}" already exists. Nothing was created.`);
      return toolJson({ created: rows[0] });
    }
    case 'samplevx_build_project': {
      const built = buildProject(args);
      if (!built.project) return toolText(`Nothing written. Fix and call again:\n- ${built.errors.join('\n- ')}`, true);
      const p = built.project;
      const exists = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&name_key=eq.${encodeURIComponent(p.name.toLowerCase())}&select=id&limit=1`)) as Row[] | null;
      if (!exists) return failed;
      const plan = { title: p.name, bpm: p.bpm, key: p.key, tracks: built.summary, substitutions: built.substitutions };
      if (exists[0] && args.replace !== true) return toolText(`A project named "${p.name}" already exists (id ${exists[0].id}). Nothing was written. Use another title, or ask the user whether to replace it and call again with replace: true and confirm: true.`);
      if (args.confirm !== true) {
        return toolText(`Not written yet. Ask the user: ${exists[0] ? 'REPLACE the existing' : 'create the'} project "${p.name}" (${p.bpm} BPM, ${p.key}, ${p.tracks.length} tracks)? If yes, call again with the same parameters and confirm: true.\n${JSON.stringify(plan, null, 2)}`);
      }
      const body = { name: p.name, name_key: p.name.toLowerCase(), bpm: p.bpm, data: { ...p, id: exists[0]?.id ?? p.id }, updated_at: new Date().toISOString() };
      const rows = (await db.rest(exists[0] ? `mcp_project_drafts?user_id=eq.${uid}&id=eq.${exists[0].id}` : 'mcp_project_drafts?on_conflict=user_id,name_key', {
        method: exists[0] ? 'PATCH' : 'POST',
        headers: { Prefer: exists[0] ? 'return=representation' : 'resolution=ignore-duplicates,return=representation' },
        // The row takes the project's id, so a later replace keeps it and the app updates the same project instead of adding a copy.
        body: JSON.stringify(exists[0] ? body : { id: p.id, user_id: userId, ...body }),
      })) as Row[] | null;
      if (!rows) return toolText('The project could not be saved (server error).', true);
      if (!rows[0]) return toolText(`A project named "${p.name}" already exists. Nothing was written.`);
      return toolJson({ created: { id: rows[0].id, ...plan, replaced: !!exists[0] }, next: 'Use samplevx_get_project to read it and samplevx_write_midi to add notes.' });
    }
    case 'samplevx_write_midi': {
      if (typeof args.project_id !== 'string' || !UUID.test(args.project_id)) return toolText('project_id must be a project id from samplevx_list_projects.', true);
      const mode = args.mode === undefined ? 'append' : args.mode;
      if (mode !== 'append' && mode !== 'replace') return toolText('mode must be "append" or "replace".', true);
      const role = args.role === undefined ? undefined : ROLES.find((r) => r === args.role);
      if (args.role !== undefined && !role) return toolText(`role must be one of ${ROLES.join(', ')}.`, true);
      if ((args.track_id === undefined) === (role === undefined)) return toolText('Give exactly one of track_id or role.', true);
      const rows = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&id=eq.${args.project_id}&select=${DRAFT_COLS}&limit=1`)) as Row[] | null;
      if (!rows) return failed;
      const row = rows[0];
      if (!row) return toolText('No project with this id.', true);
      if (!row.data) return toolText('This is a plain draft without tracks. Build it with samplevx_build_project first.', true);
      const project = row.data;
      const hits = project.tracks.filter((t) => (args.track_id !== undefined ? t.id === args.track_id : t.role === role));
      if (hits.length !== 1) return toolText(hits.length ? `${hits.length} tracks have the role "${role}": use track_id.` : 'No such track. Use the ids from samplevx_get_project.', true);
      const track = hits[0];
      if (track.kind !== 'midi') return toolText(`Track "${track.name}" is an audio track and takes no notes.`, true);
      const noteClips = track.clips.filter((c) => c.notes);
      let startBar = 0;
      let clip: (typeof noteClips)[number] | undefined = noteClips[0];
      if (args.start_bar !== undefined) {
        if (typeof args.start_bar !== 'number' || !Number.isInteger(args.start_bar) || args.start_bar < 1 || args.start_bar > MAX_SONG_BARS) return toolText(`start_bar must be a whole number 1-${MAX_SONG_BARS}.`, true);
        startBar = args.start_bar - 1;
        clip = noteClips.find((c) => c.start === startBar);
      } else if (noteClips.length > 1) {
        return toolText(`Track "${track.name}" has ${noteClips.length} clips (start bars ${noteClips.map((c) => c.start + 1).join(', ')}): give start_bar.`, true);
      }
      if (clip && args.start_bar === undefined) startBar = clip.start;
      const bars = args.bars === undefined ? (clip?.length ?? 4) : args.bars;
      if (typeof bars !== 'number' || !Number.isInteger(bars) || bars < 1 || bars > MAX_BARS) return toolText(`bars must be a whole number 1-${MAX_BARS}.`, true);
      if (mode === 'append' && clip && bars < clip.length) return toolText(`bars (${bars}) is shorter than the existing clip (${clip.length}). Use mode "replace" to shorten it.`, true);
      if (track.clips.some((c) => c !== clip && c.start < startBar + bars && startBar < c.start + c.length) && (!clip || bars > clip.length)) return toolText(`A new clip at bar ${startBar + 1} (${bars} bars) would overlap another clip of this track. Choose another start_bar or bars.`, true);
      const conv = convertNotes(args.notes, bars);
      let merged: Note[] = conv.notes;
      if (!conv.errors.length && mode === 'append' && clip?.notes?.length) {
        // The same checks over old + new notes, so an overlap with what is already there is found too.
        const again = convertNotes([...clip.notes, ...conv.notes].map((n) => ({ pitch: n.pitch, start_beat: n.start * 4, length_beats: n.length * 4, velocity: n.velocity })), bars);
        conv.errors.push(...again.errors);
        merged = again.notes;
      }
      if (conv.errors.length) return toolText(`Nothing written. Fix and call again:\n- ${conv.errors.slice(0, 20).join('\n- ')}${conv.errors.length > 20 ? `\n- … ${conv.errors.length - 20} more` : ''}`, true);
      if (!merged.length) return toolText('notes is empty: nothing to write.', true);
      if (mode === 'replace' && args.confirm !== true) {
        return toolText(`Not written yet. REPLACE would delete the ${clip?.notes?.length ?? 0} existing notes of "${track.name}" and write ${merged.length} new ones. Ask the user; if yes, call again with mode: "replace" and confirm: true.`);
      }
      const nextClip = { ...(clip ?? { id: newClipId(), sampleId: '', start: startBar, offset: 0 }), length: bars, notes: merged };
      const next: Project = { ...project, updatedAt: Date.now(), tracks: project.tracks.map((t) => (t === track ? { ...t, clips: clip ? t.clips.map((c) => (c === clip ? nextClip : c)) : [...t.clips, nextClip] } : t)) };
      // Only write when nobody changed the project since it was read (updated_at), so two edits never overwrite each other.
      const guard = row.updated_at ? `&updated_at=eq.${encodeURIComponent(row.updated_at)}` : '';
      const saved = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&id=eq.${row.id}${guard}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ data: next, updated_at: new Date().toISOString() }),
      })) as Row[] | null;
      if (!saved) return toolText('The notes could not be saved (server error).', true);
      if (!saved[0]) return toolText('The project changed in the meantime. Read it again with samplevx_get_project and retry.', true);
      return toolJson({ written: { project: project.name, track: track.name, track_id: track.id, mode, added: conv.notes.length, ...noteSummary(merged, bars) } });
    }
    case 'samplevx_release_check': {
      if (typeof args.project_id !== 'string' || !UUID.test(args.project_id)) return toolText('project_id must be a project id from samplevx_list_projects.', true);
      const rows = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&id=eq.${args.project_id}&select=${DRAFT_COLS}&limit=1`)) as Row[] | null;
      if (!rows) return failed;
      if (!rows[0]) return toolText('No project with this id.', true);
      if (!rows[0].data) return toolText('This is a plain draft without tracks. Build it with samplevx_build_project first.', true);
      return toolJson(releaseCheck(rows[0].data, rows[0].data.lyrics, rows[0].data.vocalRequest));
    }
    case 'samplevx_set_lyrics': {
      if (typeof args.project_id !== 'string' || !UUID.test(args.project_id)) return toolText('project_id must be a project id from samplevx_list_projects.', true);
      const v = validateLyrics(args);
      if (!v.lyrics) return toolText(`Nothing written. Fix and call again:\n- ${v.errors.join('\n- ')}`, true);
      if (args.generate !== undefined && typeof args.generate !== 'boolean') return toolText('generate must be true or false.', true);
      const rows = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&id=eq.${args.project_id}&select=${DRAFT_COLS}&limit=1`)) as Row[] | null;
      if (!rows) return failed;
      const row = rows[0];
      if (!row) return toolText('No project with this id.', true);
      if (!row.data) return toolText('This is a plain draft without tracks. Build it with samplevx_build_project first.', true);
      const stats = lyricStats(v.lyrics.sections);
      const old = row.data.lyrics;
      if (old?.sections.length && args.confirm !== true) {
        return toolText(`Not written yet. The project already has lyrics (${lyricStats(old.sections).lines} lines). Ask the user whether to REPLACE them with these ${stats.lines} lines; if yes, call again with confirm: true.`);
      }
      if (args.generate === true && args.confirm !== true) {
        return toolText(`Not queued yet. Ask the user: queue the AI vocal (spoken text-to-speech, not singing) with these ${stats.lines} lines / ${stats.chars} characters? It uses the user's own ElevenLabs credits when it is generated in the app (about one credit per character; the app does not track credits). If yes, call again with generate: true and confirm: true. ${stats.chars > MAX_LYRIC_CHARS * 0.8 ? 'Note: close to the length limit.' : ''}`);
      }
      const lyrics: Lyrics = { ...v.lyrics, title: v.lyrics.title || old?.title || row.data.name };
      const vocalRequest: VocalRequest | undefined = args.generate === true ? { status: 'queued', queuedAt: Date.now(), chars: stats.chars, lines: stats.lines, mode: 'speech' } : args.generate === false ? undefined : row.data.vocalRequest;
      const next: Project = { ...row.data, updatedAt: Date.now(), lyrics, vocalRequest };
      const guard = row.updated_at ? `&updated_at=eq.${encodeURIComponent(row.updated_at)}` : '';
      const saved = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&id=eq.${row.id}${guard}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ data: next, updated_at: new Date().toISOString() }),
      })) as Row[] | null;
      if (!saved) return toolText('The lyrics could not be saved (server error).', true);
      if (!saved[0]) return toolText('The project changed in the meantime. Read it again with samplevx_get_project and retry.', true);
      return toolJson({
        saved: { project: row.data.name, title: lyrics.title, ...stats, replaced: !!old?.sections.length, text: lyricsText(lyrics.sections) },
        vocal: vocalRequest ? { status: 'queued', mode: 'speech', note: 'Queued, not generated. The vocal is made in the app with the user\'s own ElevenLabs credits; this connector spent nothing. A cloned voice speaks, it does not sing.' } : { status: 'none' },
      });
    }
    case 'samplevx_arrange': {
      if (typeof args.project_id !== 'string' || !UUID.test(args.project_id)) return toolText('project_id must be a project id from samplevx_list_projects.', true);
      if (!Array.isArray(args.ops) || !args.ops.length || args.ops.length > 64) return toolText('ops must be a list of 1 to 64 operations.', true);
      const rows = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&id=eq.${args.project_id}&select=${DRAFT_COLS}&limit=1`)) as Row[] | null;
      if (!rows) return failed;
      const row = rows[0];
      if (!row) return toolText('No project with this id.', true);
      if (!row.data) return toolText('This is a plain draft without tracks. Build it with samplevx_build_project first.', true);
      const result = arrangeProject(row.data, args.ops as ArrangeOp[], newClipId);
      if (result.errors.length) return toolText(`Nothing written. Fix and call again:\n- ${result.errors.slice(0, 20).join('\n- ')}`, true);
      const guard = row.updated_at ? `&updated_at=eq.${encodeURIComponent(row.updated_at)}` : '';
      const saved = (await db.rest(`mcp_project_drafts?user_id=eq.${uid}&id=eq.${row.id}${guard}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ data: { ...result.project, updatedAt: Date.now() }, updated_at: new Date().toISOString() }),
      })) as Row[] | null;
      if (!saved) return toolText('The arrangement could not be saved (server error).', true);
      if (!saved[0]) return toolText('The project changed in the meantime. Read it again with samplevx_get_project and retry.', true);
      return toolJson({ arranged: { project: row.data.name, applied: result.applied, ...summarizeProject(result.project, saved[0]).arrangement } });
    }
    default:
      return null;
  }
}

const isWriteTool = (t: Tool) => t.annotations.readOnlyHint !== true;

type Principal = { userId: string; scope: string[]; grantId: string | null };

function unauthorized(env: McpEnv, invalid: boolean): Response {
  const meta = env.oauth ? `resource_metadata="${resourceMetadataUrl(env.oauth)}"` : '';
  const challenge = ['Bearer', [invalid && env.oauth ? 'error="invalid_token"' : '', meta].filter(Boolean).join(', ')].join(' ').trim();
  return new Response('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': challenge } });
}

function insufficientScope(env: McpEnv): Response {
  const meta = env.oauth ? `, resource_metadata="${resourceMetadataUrl(env.oauth)}"` : '';
  return new Response(JSON.stringify({ error: 'insufficient_scope', error_description: `This tool needs the scope ${SCOPE_WRITE}.` }), {
    status: 403,
    headers: { 'Content-Type': 'application/json', 'WWW-Authenticate': `Bearer error="insufficient_scope", scope="${SCOPE_WRITE}"${meta}` },
  });
}

export async function handle(req: Request, env: McpEnv, f: Fetch = fetch, nowMs: number = Date.now()): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
  const staticOk = !!env.token && env.token.length >= 32 && !!env.userId && UUID.test(env.userId);
  // Not configured = 503 before anything is read or compared.
  if ((!staticOk && !env.oauth) || !env.supabaseUrl || !env.serviceKey) return new Response('MCP server is not configured', { status: 503 });
  // Fast path: no token = 401 at once, nothing else is awaited (a slow cold 401 timed out SoulVX's connector).
  const given = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim() ?? '';
  if (!given) return unauthorized(env, false);

  let who: Principal | null = null;
  if (staticOk && same(given, env.token!)) {
    who = { userId: env.userId!, scope: [SCOPE_READ, SCOPE_WRITE], grantId: null }; // the owner's fallback token
  } else if (env.oauth && given.split('.').length === 3) {
    const c = await verifyAccessToken(env.oauth, given, Math.floor(nowMs / 1000));
    if (c) who = { userId: c.sub, scope: parseScope(c.scope), grantId: c.gid };
  }
  if (!who) return unauthorized(env, true);
  const canWrite = hasWrite(who.scope);

  let msg: { jsonrpc?: string; id?: unknown; method?: string; params?: Json };
  try {
    msg = await req.json();
  } catch {
    return rpcError(null, -32700, 'Parse error');
  }
  if (!msg || Array.isArray(msg) || typeof msg.method !== 'string') return rpcError(null, -32600, 'Invalid request');
  if (msg.id === undefined) return new Response(null, { status: 202 }); // notification

  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion;
      const protocolVersion = typeof asked === 'string' && PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0];
      return reply({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER } });
    }
    case 'ping':
      return reply({ jsonrpc: '2.0', id: msg.id, result: {} });
    case 'tools/list':
      // Without the write scope the write tools are not shown at all.
      return reply({ jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS.filter((t) => canWrite || !isWriteTool(t)) } });
    case 'tools/call': {
      const name = msg.params?.name;
      const args = (msg.params?.arguments ?? {}) as Json;
      const tool = TOOLS.find((t) => t.name === name);
      if (typeof name !== 'string' || !tool) return rpcError(msg.id, -32602, 'Unknown tool');
      if (isWriteTool(tool) && !canWrite) return insufficientScope(env);
      // Read tools run while the grant is checked (one round trip less, a cold function timed out on slow clients); their answer is
      // dropped when the grant turns out revoked. Write tools wait for the grant first, so a revoked grant never writes.
      const run = (): Promise<unknown> => withDeadline(callTool(name, args, who.userId, env, f).catch(() => toolText('Internal error.', true)), TOOL_TIMEOUT_MS, name);
      const early = who.grantId && !isWriteTool(tool) ? run() : null;
      if (who.grantId) {
        // The access token lives 15 minutes, but a revoked grant ends it at once.
        const grant = await new Db(env, f).rest(`mcp_oauth_grants?id=eq.${who.grantId}&user_id=eq.${encodeURIComponent(who.userId)}&revoked_at=is.null&select=id&limit=1`);
        if (!grant) return new Response('Service unavailable', { status: 503 });
        if (!grant[0]) return unauthorized(env, true);
      }
      return reply({ jsonrpc: '2.0', id: msg.id, result: await (early ?? run()) });
    }
    default:
      return rpcError(msg.id, -32601, 'Method not found');
  }
}
