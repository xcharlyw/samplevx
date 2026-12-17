import { POST } from '../api/packs';

const ENV = { SUPABASE_URL: 'https://sb.example', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service' };
const req = (body: object, token: string | null = 'tok') =>
  new Request('https://x.example/api/packs', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

describe('delete-account', () => {
  const calls: { url: string; method: string }[] = [];
  const realFetch = global.fetch;
  beforeEach(() => {
    Object.assign(process.env, ENV);
    calls.length = 0;
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, method: init?.method ?? 'GET' });
      if (u.endsWith('/auth/v1/user')) return Response.json({ id: 'u1', email: 'a@b.c', email_confirmed_at: '2026-01-01' });
      if (u.includes('/object/list/')) return Response.json([{ name: 'avatar.jpg' }]);
      return Response.json({});
    }) as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
    for (const k of Object.keys(ENV)) delete process.env[k];
  });

  it('refuses without the confirm word, without sign-in and without the service key', async () => {
    expect((await POST(req({ action: 'delete-account' }))).status).toBe(400);
    expect((await POST(req({ action: 'delete-account', confirm: 'LÖSCHEN' }, null))).status).toBe(401);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect((await POST(req({ action: 'delete-account', confirm: 'LÖSCHEN' }))).status).toBe(503);
  });

  it('deletes the caller\'s files and then only the caller\'s auth user', async () => {
    const res = await POST(req({ action: 'delete-account', confirm: 'LÖSCHEN', userId: 'someone-else' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true });
    const del = calls.filter((c) => c.method === 'DELETE').map((c) => c.url);
    expect(del).toContain('https://sb.example/storage/v1/object/community');
    expect(del).toContain('https://sb.example/auth/v1/admin/users/u1');
    expect(del.some((u) => u.includes('someone-else'))).toBe(false);
  });

  it('reports a failed user delete', async () => {
    (global.fetch as jest.Mock).mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/auth/v1/user')) return Response.json({ id: 'u1', email_confirmed_at: 'x' });
      if (init?.method === 'DELETE' && String(url).includes('/auth/v1/admin')) return new Response('no', { status: 500 });
      return Response.json([]);
    });
    expect((await POST(req({ action: 'delete-account', confirm: 'LÖSCHEN' }))).status).toBe(502);
  });
});
