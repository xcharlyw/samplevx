// SampleVX MCP server v1 (private, bearer token). Streamable HTTP, stateless, JSON answers only.
// Plain TypeScript with no Deno or Node imports, so jest (tests/mcp.test.ts) and the Edge Function (index.ts) run the same code.
// Env: SAMPLEVX_MCP_TOKEN (the client's bearer token), SAMPLEVX_MCP_USER_ID (whose data it is), SUPABASE_URL,
// SUPABASE_SERVICE_ROLE_KEY. The token is never logged or answered. No Google API, token or scope is used here.

export type McpEnv = { token?: string; userId?: string; supabaseUrl?: string; serviceKey?: string };
type Fetch = typeof fetch;

const PROTOCOLS = ['2025-06-18', '2025-03-26'];
const SERVER = { name: 'samplevx', title: 'SampleVX', version: '1.0.0' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Json = Record<string, unknown>;
type Tool = { name: string; title: string; description: string; inputSchema: Json; annotations: Json };

const NO_ARGS = { type: 'object', properties: {}, additionalProperties: false };
const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const TOOLS: Tool[] = [
  {
    name: 'samplevx_list_projects',
    title: 'List SampleVX project drafts',
    description:
      'Lists project drafts made through this connector (name, BPM, created). The full projects of the app live in the user\'s Google Drive and are NOT read by this connector.',
    inputSchema: NO_ARGS,
    annotations: ro,
  },
  {
    name: 'samplevx_get_project',
    title: 'Get one SampleVX project draft',
    description: 'One project draft by id (summary only, no audio).',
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
];

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
const rpcError = (id: unknown, code: number, message: string) => reply({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const toolText = (text: string, isError = false) => ({ content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) });
const toolJson = (data: unknown) => toolText(JSON.stringify(data, null, 2));

/** Constant-time string comparison (no early exit on the first differing character). */
function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

class Db {
  constructor(private env: McpEnv, private f: Fetch) {}
  async rest(path: string, init: RequestInit = {}): Promise<unknown[] | null> {
    const res = await this.f(`${this.env.supabaseUrl!.replace(/\/$/, '')}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: this.env.serviceKey!, Authorization: `Bearer ${this.env.serviceKey!}`, 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) },
    });
    return res.ok ? ((await res.json().catch(() => [])) as unknown[]) : null;
  }
}

const DRAFT_COLS = 'id,name,bpm,created_at';
const PACK_COLS = 'id,title,artist,label,genre,bpm_min,bpm_max,key,description';
const PROFILE_COLS = 'handle,display_name,genre,bio';

async function callTool(name: string, args: Json, env: McpEnv, f: Fetch) {
  const db = new Db(env, f);
  const uid = encodeURIComponent(env.userId!);
  const failed = toolText('Die Daten konnten gerade nicht gelesen werden (server error).', true);
  switch (name) {
    case 'samplevx_list_projects': {
      const rows = await db.rest(`mcp_project_drafts?user_id=eq.${uid}&select=${DRAFT_COLS}&order=created_at.desc&limit=50`);
      return rows ? toolJson({ drafts: rows, note: 'Only drafts made through this connector. The projects of the app are in Google Drive and are not read here.' }) : failed;
    }
    case 'samplevx_get_project': {
      if (typeof args.id !== 'string' || !UUID.test(args.id)) return toolText('id must be a draft id from samplevx_list_projects.', true);
      const rows = await db.rest(`mcp_project_drafts?user_id=eq.${uid}&id=eq.${args.id}&select=${DRAFT_COLS}&limit=1`);
      if (!rows) return failed;
      return rows[0] ? toolJson(rows[0]) : toolText('No draft with this id.', true);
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
        body: JSON.stringify({ user_id: env.userId, name: pname, name_key: pname.toLowerCase(), bpm }),
      });
      if (!rows) return toolText('The draft could not be saved (server error).', true);
      if (!rows[0]) return toolText(`A draft named "${pname}" already exists. Nothing was created.`);
      return toolJson({ created: rows[0] });
    }
    default:
      return null;
  }
}

export async function handle(req: Request, env: McpEnv, f: Fetch = fetch): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
  // Not configured = 503 before anything is read or compared.
  if (!env.token || env.token.length < 32 || !env.userId || !UUID.test(env.userId) || !env.supabaseUrl || !env.serviceKey) {
    return new Response('MCP server is not configured', { status: 503 });
  }
  const given = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim() ?? '';
  if (!given || !same(given, env.token)) return new Response('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } });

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
      return reply({ jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } });
    case 'tools/call': {
      const name = msg.params?.name;
      const args = (msg.params?.arguments ?? {}) as Json;
      if (typeof name !== 'string' || !TOOLS.some((t) => t.name === name)) return rpcError(msg.id, -32602, 'Unknown tool');
      try {
        return reply({ jsonrpc: '2.0', id: msg.id, result: await callTool(name, args, env, f) });
      } catch {
        return reply({ jsonrpc: '2.0', id: msg.id, result: toolText('Internal error.', true) });
      }
    }
    default:
      return rpcError(msg.id, -32601, 'Method not found');
  }
}
