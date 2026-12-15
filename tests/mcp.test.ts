import { handle, TOOLS, type McpEnv } from '../supabase/functions/mcp/handler';

const TOKEN = 'test-token-'.padEnd(40, 'x');
const env: McpEnv = { token: TOKEN, userId: '11111111-1111-4111-8111-111111111111', supabaseUrl: 'https://sb.example', serviceKey: 'service-fake' };

function rpc(method: string, params?: unknown, auth: string | null = `Bearer ${TOKEN}`, id: number | null = 1) {
  return new Request('http://x/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, params }),
  });
}

/** A tiny fake of the drafts table: unique on name_key, like the SQL. */
function fakeDb() {
  const drafts: Record<string, unknown>[] = [];
  const calls: { url: string; method: string }[] = [];
  const f = jest.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method ?? 'GET' });
    if (u.includes('/mcp_project_drafts') && init?.method === 'POST') {
      const row = JSON.parse(String(init.body));
      if (drafts.some((d) => d.name_key === row.name_key)) return new Response('[]');
      const made = { id: '22222222-2222-4222-8222-222222222222', name: row.name, bpm: row.bpm, created_at: 'now', name_key: row.name_key };
      drafts.push(made);
      return new Response(JSON.stringify([{ id: made.id, name: made.name, bpm: made.bpm, created_at: made.created_at }]));
    }
    if (u.includes('/mcp_project_drafts')) return new Response(JSON.stringify(drafts.map(({ name_key, ...rest }) => rest)));
    if (u.includes('/packs?')) return new Response(JSON.stringify([{ id: 'drknss', title: 'DRKNSS Pack' }]));
    return new Response('[]');
  }) as unknown as typeof fetch;
  return { f, drafts, calls };
}

const result = async (res: Response) => (await res.json()).result;

describe('MCP server', () => {
  it('answers 401 without or with a wrong token', async () => {
    const db = fakeDb();
    expect((await handle(rpc('tools/list', undefined, null), env, db.f)).status).toBe(401);
    expect((await handle(rpc('tools/list', undefined, 'Bearer nope'), env, db.f)).status).toBe(401);
    expect(db.calls).toHaveLength(0);
  });

  it('answers 503 and reads nothing when the server is not configured', async () => {
    const db = fakeDb();
    for (const bad of [{ ...env, token: undefined }, { ...env, userId: undefined }, { ...env, serviceKey: undefined }, { ...env, token: 'short' }]) {
      expect((await handle(rpc('tools/list'), bad, db.f)).status).toBe(503);
    }
    expect(db.calls).toHaveLength(0);
  });

  it('initializes with a supported protocol version', async () => {
    const r = await result(await handle(rpc('initialize', { protocolVersion: '2025-03-26' }), env, fakeDb().f));
    expect(r.protocolVersion).toBe('2025-03-26');
    expect(r.serverInfo.name).toBe('samplevx');
    const other = await result(await handle(rpc('initialize', { protocolVersion: '1999-01-01' }), env, fakeDb().f));
    expect(other.protocolVersion).toBe('2025-06-18');
  });

  it('accepts notifications with 202 and refuses GET', async () => {
    expect((await handle(rpc('notifications/initialized', undefined, `Bearer ${TOKEN}`, null), env, fakeDb().f)).status).toBe(202);
    expect((await handle(new Request('http://x/mcp'), env, fakeDb().f)).status).toBe(405);
  });

  it('lists tools, each with a title and honest annotations', async () => {
    const r = await result(await handle(rpc('tools/list'), env, fakeDb().f));
    expect(r.tools.map((t: { name: string }) => t.name)).toEqual(TOOLS.map((t) => t.name));
    for (const t of r.tools) {
      expect(t.title).toBeTruthy();
      expect(typeof t.annotations.readOnlyHint).toBe('boolean');
      // only the tools that can overwrite (replace modes, issue #197) say so
      expect(t.annotations.destructiveHint).toBe(['samplevx_build_project', 'samplevx_write_midi', 'samplevx_set_lyrics'].includes(t.name));
    }
    expect(r.tools.find((t: { name: string }) => t.name === 'samplevx_create_project').annotations.readOnlyHint).toBe(false);
    expect(TOOLS.some((t) => /delete|buy|pay|vocal/i.test(t.name))).toBe(false);
  });

  it('reads packs with named columns only', async () => {
    const db = fakeDb();
    const r = await result(await handle(rpc('tools/call', { name: 'samplevx_list_packs', arguments: {} }), env, db.f));
    expect(r.content[0].text).toContain('DRKNSS Pack');
    expect(db.calls[0].url).toContain('status=eq.published');
    expect(db.calls[0].url).not.toContain('select=*');
  });

  it('filters user data by the configured user id', async () => {
    const db = fakeDb();
    await handle(rpc('tools/call', { name: 'samplevx_community_profile', arguments: {} }), env, db.f);
    expect(db.calls[0].url).toContain(`user_id=eq.${env.userId}`);
  });

  it('writes nothing without confirm and asks the question', async () => {
    const db = fakeDb();
    const r = await result(await handle(rpc('tools/call', { name: 'samplevx_create_project', arguments: { name: 'Neu', bpm: 155 } }), env, db.f));
    expect(r.content[0].text).toContain('confirm: true');
    expect(db.calls).toHaveLength(0);
    const no = await result(await handle(rpc('tools/call', { name: 'samplevx_create_project', arguments: { name: 'Neu', confirm: 'true' } }), env, db.f));
    expect(no.content[0].text).toContain('Not created');
    expect(db.calls).toHaveLength(0);
  });

  it('creates once with confirm and a retry creates no duplicate', async () => {
    const db = fakeDb();
    const call = () => handle(rpc('tools/call', { name: 'samplevx_create_project', arguments: { name: 'Neu', bpm: 155, confirm: true } }), env, db.f);
    expect((await result(await call())).content[0].text).toContain('created');
    expect((await result(await call())).content[0].text).toContain('already exists');
    expect(db.drafts).toHaveLength(1);
  });

  it('validates input and unknown tools', async () => {
    const db = fakeDb();
    const bad = await result(await handle(rpc('tools/call', { name: 'samplevx_create_project', arguments: { name: 'x', bpm: 9, confirm: true } }), env, db.f));
    expect(bad.isError).toBe(true);
    expect(db.calls).toHaveLength(0);
    const unknown = await (await handle(rpc('tools/call', { name: 'samplevx_delete_all', arguments: {} }), env, db.f)).json();
    expect(unknown.error.code).toBe(-32602);
  });

  it('never answers the token or the service key', async () => {
    const db = fakeDb();
    const text = await (await handle(rpc('tools/call', { name: 'samplevx_list_projects', arguments: {} }), env, db.f)).text();
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('service-fake');
  });
});

describe('MCP server: a stalled database', () => {
  it('answers a read tool with a structured error instead of hanging', async () => {
    // The fake never answers by itself; it only rejects when the call's abort signal fires.
    const f = jest.fn((_url: string | URL, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted')))),
    ) as unknown as typeof fetch;
    jest.useFakeTimers();
    try {
      const p = handle(rpc('tools/call', { name: 'samplevx_list_packs', arguments: {} }), env, f);
      await jest.advanceTimersByTimeAsync(20000);
      const r = await result(await p);
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});
